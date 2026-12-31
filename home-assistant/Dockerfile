# Home Assistant builds this on the device: the released image, started as its app.
ARG BUILD_VERSION
FROM ghcr.io/mikejhill/waymark:${BUILD_VERSION}
# Port 29296 has the API alone, for tokens. Home Assistant opens it to the network only when a person
# gives it a port on the app's Configuration page.
# 172.30.32.2 is where Home Assistant's proxy asks from; every other address is turned away.
ENV WAYMARK_PLAIN_HTTP=true \
    WAYMARK_PORT=8099 \
    WAYMARK_HOME_ASSISTANT=172.30.32.2 \
    WAYMARK_API_PORT=29296 \
    WAYMARK_TLS_NAMES=homeassistant.local
# Home Assistant gives /data to root. The program takes it over, then goes on without root.
USER root
CMD ["node", "dist/home-assistant.js"]
