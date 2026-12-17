FROM ghcr.io/inti-cmnb/kicad8_auto_full:latest

WORKDIR /app
COPY kibot.yaml server.py ./

EXPOSE 4101
CMD ["python3", "/app/server.py"]
