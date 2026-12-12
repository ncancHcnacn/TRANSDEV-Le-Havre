// Stockage dans une base SQLite servie par rqlite (conteneur `db`, API HTTP).
//
// Une table par collection (comptes, messages, tickets...), une ligne par
// element : `grp` (premier niveau pour les collections a deux niveaux, vide
// sinon), `id`, `pos` (ordre des listes) et `data` (l'element en JSON).
//
// Le serveur garde les donnees en memoire pour repondre vite. A chaque
// modification, `save` compare la collection a ce qui est deja en base et
// n'ecrit que les lignes ajoutees, modifiees ou retirees, dans une seule
// transaction. En cas d'echec, rien n'est marque comme enregistre : la
// sauvegarde suivante renvoie les memes lignes.
use serde::{de::DeserializeOwned, Serialize};
use serde_json::{json, Map, Value};
use std::{collections::HashMap, sync::Arc, time::Duration};
use tokio::sync::Mutex;

// Forme d'une collection.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Shape {
    // Liste ordonnee d'objets (identifiant : champ "id", sinon la position).
    List,
    // Dictionnaire cle -> valeur.
    Map,
    // Dictionnaire a deux niveaux (ex. utilisateur -> fil -> date de lecture).
    Map2,
}

#[derive(Clone, Copy)]
pub struct Coll {
    pub table: &'static str,
    // Ancien fichier JSON, importe une fois au premier demarrage.
    pub file: &'static str,
    pub shape: Shape,
}

// (grp, id) -> (pos, json)
type Rows = HashMap<(String, String), (i64, String)>;

// Etat enregistre d'une collection : None = valeur absente (null).
#[derive(Default)]
struct Saved {
    null: bool,
    rows: Rows,
}

#[derive(Clone)]
pub struct Db {
    url: String,
    http: reqwest::Client,
    saved: Arc<Mutex<HashMap<&'static str, Saved>>>,
}

// Decoupe une valeur JSON en lignes, selon la forme de la collection.
pub fn to_rows(v: &Value, shape: Shape) -> Option<Rows> {
    let mut rows = Rows::new();
    match (shape, v) {
        (_, Value::Null) => return None,
        (Shape::List, Value::Array(items)) => {
            for (i, it) in items.iter().enumerate() {
                let id = it
                    .get("id")
                    .and_then(|x| x.as_str())
                    .map(str::to_string)
                    .unwrap_or_else(|| i.to_string());
                rows.insert((String::new(), id), (i as i64, it.to_string()));
            }
        }
        (Shape::Map, Value::Object(m)) => {
            for (k, x) in m {
                rows.insert((String::new(), k.clone()), (0, x.to_string()));
            }
        }
        (Shape::Map2, Value::Object(m)) => {
            for (g, inner) in m {
                if let Value::Object(inner) = inner {
                    for (k, x) in inner {
                        rows.insert((g.clone(), k.clone()), (0, x.to_string()));
                    }
                }
            }
        }
        _ => {
            tracing::error!("forme inattendue pour {shape:?}");
        }
    }
    Some(rows)
}

// Reconstruit la valeur JSON a partir des lignes.
pub fn from_rows(rows: &Rows, shape: Shape) -> Value {
    match shape {
        Shape::List => {
            let mut v: Vec<(&i64, &String)> = rows.values().map(|(p, d)| (p, d)).collect();
            v.sort_by_key(|(p, _)| **p);
            Value::Array(
                v.into_iter()
                    .filter_map(|(_, d)| serde_json::from_str(d).ok())
                    .collect(),
            )
        }
        Shape::Map => Value::Object(
            rows.iter()
                .filter_map(|((_, k), (_, d))| Some((k.clone(), serde_json::from_str(d).ok()?)))
                .collect(),
        ),
        Shape::Map2 => {
            let mut out = Map::new();
            for ((g, k), (_, d)) in rows {
                if let Ok(x) = serde_json::from_str(d) {
                    out.entry(g.clone())
                        .or_insert_with(|| Value::Object(Map::new()))
                        .as_object_mut()
                        .map(|m| m.insert(k.clone(), x));
                }
            }
            Value::Object(out)
        }
    }
}

// Requetes a envoyer pour passer de `old` a `new` (lignes modifiees seulement).
pub fn diff(table: &str, old: &Rows, new: &Rows) -> Vec<Value> {
    let mut out = Vec::new();
    for ((g, id), (pos, data)) in new {
        if old.get(&(g.clone(), id.clone())) != Some(&(*pos, data.clone())) {
            out.push(json!([
                format!(
                    "INSERT INTO {table}(grp, id, pos, data) VALUES(?, ?, ?, ?) \
                     ON CONFLICT(grp, id) DO UPDATE SET pos = excluded.pos, data = excluded.data"
                ),
                g,
                id,
                pos,
                data
            ]));
        }
    }
    for (g, id) in old.keys() {
        if !new.contains_key(&(g.clone(), id.clone())) {
            out.push(json!([
                format!("DELETE FROM {table} WHERE grp = ? AND id = ?"),
                g,
                id
            ]));
        }
    }
    out
}

impl Db {
    // Attend que la base reponde (au plus 2 minutes), puis cree les tables.
    pub async fn connect(url: &str, colls: &[Coll]) -> Db {
        let db = Db {
            url: url.trim_end_matches('/').to_string(),
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(30))
                .build()
                .expect("client http"),
            saved: Arc::new(Mutex::new(HashMap::new())),
        };
        let mut tries = 0;
        loop {
            match db.http.get(format!("{}/readyz", db.url)).send().await {
                Ok(r) if r.status().is_success() => break,
                _ if tries >= 60 => panic!("base de donnees injoignable sur {}", db.url),
                _ => {
                    if tries % 5 == 0 {
                        tracing::info!("attente de la base de donnees ({})...", db.url);
                    }
                    tries += 1;
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
            }
        }
        let mut ddl = vec![json!(
            "CREATE TABLE IF NOT EXISTS meta (coll TEXT PRIMARY KEY, shape TEXT NOT NULL)"
        )];
        for c in colls {
            ddl.push(json!(format!(
                "CREATE TABLE IF NOT EXISTS {} (grp TEXT NOT NULL, id TEXT NOT NULL, \
                 pos INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (grp, id))",
                c.table
            )));
        }
        db.execute(ddl).await.expect("creation des tables");
        db
    }

    async fn post(&self, path: &str, body: &Value) -> Result<Value, String> {
        let r = self
            .http
            .post(format!("{}{path}", self.url))
            .json(body)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let status = r.status();
        let v: Value = r.json().await.map_err(|e| e.to_string())?;
        if !status.is_success() {
            return Err(format!("HTTP {status}"));
        }
        // Erreur SQLite signalee dans le corps malgre un HTTP 200.
        if let Some(e) = v["results"]
            .as_array()
            .and_then(|rs| rs.iter().find_map(|r| r.get("error")))
        {
            return Err(e.to_string());
        }
        Ok(v)
    }

    // Ecritures en une transaction (tout ou rien).
    async fn execute(&self, stmts: Vec<Value>) -> Result<(), String> {
        if stmts.is_empty() {
            return Ok(());
        }
        self.post("/db/execute?transaction", &Value::Array(stmts))
            .await
            .map(|_| ())
    }

    async fn query(&self, sql: &str, params: &[&str]) -> Result<Vec<Vec<Value>>, String> {
        let mut stmt = vec![json!(sql)];
        stmt.extend(params.iter().map(|p| json!(p)));
        let v = self.post("/db/query?level=strong", &json!([stmt])).await?;
        Ok(v["results"][0]["values"]
            .as_array()
            .map(|rows| rows.iter().filter_map(|r| r.as_array().cloned()).collect())
            .unwrap_or_default())
    }

    // Lit une collection. None : jamais enregistree (ni en base ni dans un
    // ancien fichier JSON).
    pub async fn load<T: DeserializeOwned>(&self, c: Coll) -> Option<T> {
        let shape = self
            .query("SELECT shape FROM meta WHERE coll = ?", &[c.table])
            .await
            .unwrap_or_else(|e| panic!("lecture {} : {e}", c.table));
        let value = match shape
            .first()
            .and_then(|r| r.first())
            .and_then(|s| s.as_str())
        {
            Some("null") => {
                self.saved.lock().await.insert(
                    c.table,
                    Saved {
                        null: true,
                        rows: Rows::new(),
                    },
                );
                return None;
            }
            Some(_) => {
                let rows: Rows = self
                    .query(&format!("SELECT grp, id, pos, data FROM {}", c.table), &[])
                    .await
                    .unwrap_or_else(|e| panic!("lecture {} : {e}", c.table))
                    .into_iter()
                    .filter_map(|r| {
                        Some((
                            (
                                r.first()?.as_str()?.to_string(),
                                r.get(1)?.as_str()?.to_string(),
                            ),
                            (r.get(2)?.as_i64()?, r.get(3)?.as_str()?.to_string()),
                        ))
                    })
                    .collect();
                let v = from_rows(&rows, c.shape);
                self.saved
                    .lock()
                    .await
                    .insert(c.table, Saved { null: false, rows });
                v
            }
            None => return self.migrate(c).await,
        };
        match serde_json::from_value(value) {
            Ok(v) => Some(v),
            Err(e) => panic!("donnees illisibles dans {} : {e}", c.table),
        }
    }

    // Premier demarrage avec la base : reprise de l'ancien fichier JSON, puis
    // renommage en .migre (gardé comme sauvegarde, jamais relu).
    async fn migrate<T: DeserializeOwned>(&self, c: Coll) -> Option<T> {
        let text = std::fs::read_to_string(c.file).ok()?;
        let value: Value = serde_json::from_str(&text).ok()?;
        let parsed: T = match serde_json::from_value(value.clone()) {
            Ok(v) => v,
            Err(e) => {
                tracing::error!("ancien fichier {} illisible, ignore : {e}", c.file);
                return None;
            }
        };
        if let Err(e) = self.save_value(c, &value).await {
            panic!("migration de {} impossible : {e}", c.file);
        }
        let _ = std::fs::rename(c.file, format!("{}.migre", c.file));
        tracing::info!("{} importe dans la table {}", c.file, c.table);
        Some(parsed)
    }

    // Enregistre une collection (seules les lignes changees sont ecrites).
    pub async fn save<T: Serialize>(&self, c: Coll, val: &T) {
        let value = match serde_json::to_value(val) {
            Ok(v) => v,
            Err(e) => {
                tracing::error!("serialisation impossible {} : {e}", c.table);
                return;
            }
        };
        if let Err(e) = self.save_value(c, &value).await {
            tracing::error!("ecriture en base impossible ({}) : {e}", c.table);
        }
    }

    async fn save_value(&self, c: Coll, value: &Value) -> Result<(), String> {
        let new = to_rows(value, c.shape);
        let mut saved = self.saved.lock().await;
        let known = saved.contains_key(c.table);
        let old = saved.entry(c.table).or_default();
        let empty = Rows::new();
        let mut stmts = diff(c.table, &old.rows, new.as_ref().unwrap_or(&empty));
        let null = new.is_none();
        if !known || old.null != null {
            stmts.push(json!([
                "INSERT INTO meta(coll, shape) VALUES(?, ?) \
                 ON CONFLICT(coll) DO UPDATE SET shape = excluded.shape",
                c.table,
                if null { "null" } else { "rows" }
            ]));
        }
        self.execute(stmts).await?;
        old.null = null;
        old.rows = new.unwrap_or_default();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn liste_ordonnee_aller_retour() {
        let v = json!([{"id": "b", "n": 1}, {"id": "a", "n": 2}, {"n": 3}]);
        let rows = to_rows(&v, Shape::List).unwrap();
        assert_eq!(rows.len(), 3);
        assert_eq!(from_rows(&rows, Shape::List), v);
    }

    #[test]
    fn dictionnaire_a_deux_niveaux() {
        let v = json!({"u1": {"chat|a": 5, "ticket|9": 7}, "u2": {"x": 1}});
        let rows = to_rows(&v, Shape::Map2).unwrap();
        assert_eq!(rows.len(), 3);
        assert_eq!(from_rows(&rows, Shape::Map2), v);
    }

    #[test]
    fn seules_les_lignes_changees_sont_ecrites() {
        let a = to_rows(
            &json!([{"id": "1", "t": "x"}, {"id": "2", "t": "y"}]),
            Shape::List,
        )
        .unwrap();
        let b = to_rows(
            &json!([{"id": "1", "t": "x"}, {"id": "3", "t": "z"}]),
            Shape::List,
        )
        .unwrap();
        let d = diff("t", &a, &b);
        assert_eq!(d.len(), 2); // ajout de 3, suppression de 2
        assert!(d
            .iter()
            .any(|s| s[0].as_str().unwrap().starts_with("INSERT") && s[2] == "3"));
        assert!(d
            .iter()
            .any(|s| s[0].as_str().unwrap().starts_with("DELETE") && s[2] == "2"));
        assert!(diff("t", &a, &a).is_empty());
    }

    #[test]
    fn valeur_absente() {
        assert!(to_rows(&Value::Null, Shape::List).is_none());
    }
}
