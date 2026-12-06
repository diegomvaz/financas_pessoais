# Imagem Python usada pelos serviços "api" e "sync"
FROM python:3.14-slim

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    DB_PATH=/app/data/financas.db

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY financas/ ./financas/

# Usuário sem privilégios; /app/data é onde fica o SQLite (volume)
RUN useradd --create-home --uid 1000 app && mkdir -p /app/data && chown app:app /app/data
USER app

EXPOSE 5000
CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "2", "--timeout", "120", "--access-logfile", "-", "financas.api:app"]
