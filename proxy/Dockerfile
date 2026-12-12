# Proxy HTTPS devant Mon Espace. Le chiffrement de bout en bout du chat
# (WebCrypto) exige un contexte securise : https obligatoire hors localhost.
FROM nginx:alpine
RUN apk add --no-cache openssl
COPY gen-cert.sh /usr/local/bin/gen-cert.sh
COPY default.conf.template /etc/nginx/templates/default.conf.template
RUN chmod +x /usr/local/bin/gen-cert.sh \
 && ln -s /usr/local/bin/gen-cert.sh /docker-entrypoint.d/05-gen-cert.sh
