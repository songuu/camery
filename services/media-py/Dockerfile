FROM python:3.12-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --create-home --shell /usr/sbin/nologin camery

WORKDIR /app
COPY pyproject.toml README.md ./
COPY src ./src
COPY tests ./tests

RUN mkdir -p /data/media && chown -R camery:camery /app /data/media

ENV PYTHONPATH=/app/src
ENV CAMERY_MEDIA_ROOT=/data/media
ENV CAMERY_MEDIA_HOST=0.0.0.0
ENV CAMERY_MEDIA_PORT=8090

USER camery
EXPOSE 8090

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8090/health', timeout=2)"

CMD ["python", "-m", "camery_media.server"]
