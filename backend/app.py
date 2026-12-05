"""Backend Flask: gera connect tokens da Pluggy para o widget do frontend.

Desenvolvimento (na raiz do projeto):
    .venv\\Scripts\\python backend\\app.py
Produção: gunicorn (ver Dockerfile / docker-compose.yml).
"""
import sys
from pathlib import Path

import requests
from dotenv import load_dotenv
from flask import Flask, jsonify

# Permite importar os módulos da raiz do projeto (pluggy_client, db)
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pluggy_client import PluggyClient  # noqa: E402

load_dotenv()  # procura o .env subindo a partir desta pasta (raiz do projeto)

app = Flask(__name__)


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/connect-token")
def create_connect_token():
    try:
        token = PluggyClient().create_connect_token()
    except requests.HTTPError as e:
        return jsonify({"error": e.response.text}), e.response.status_code
    return jsonify({"accessToken": token})


if __name__ == "__main__":
    app.run(port=5000, debug=True)
