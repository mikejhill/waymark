# Home Assistant builds this on the device: the released image, started as its app.
ARG BUILD_VERSION
FROM ghcr.io/mikejhill/waymark:${BUILD_VERSION}
# 172.30.32.2 is where Home Assistant's proxy asks from; every other address is turned away.
ENV WAYMARK_PLAIN_HTTP=true \
    WAYMARK_PORT=8099 \
    WAYMARK_HOME_ASSISTANT=172.30.32.2
# Home Assistant gives /data to root. The program takes it over, then goes on without root.
USER root
CMD ["node", "dist/home-assistant.js"]
