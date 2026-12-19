FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libseccomp2 curl && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /workspace/reports && chmod 1777 /workspace/reports
WORKDIR /opt/busguard
COPY worker.py live_probe.py bench_drive.dbc ./
COPY logs/sleigh.log logs/control.csv /workspace/logs/
WORKDIR /workspace/reports
USER 10001:10001
