"""Cliente mínimo da API da Pluggy (https://docs.pluggy.ai)."""
import requests

BASE_URL = "https://api.pluggy.ai"
TIMEOUT = 30


class PluggyClient:
    """Autentica com as credenciais de UMA aplicação Pluggy (de um usuário)."""

    def __init__(self, client_id: str, client_secret: str):
        r = requests.post(
            f"{BASE_URL}/auth",
            json={"clientId": client_id, "clientSecret": client_secret},
            timeout=TIMEOUT,
        )
        r.raise_for_status()
        # API key válida por 2h
        self.headers = {"X-API-KEY": r.json()["apiKey"]}

    def _get(self, url: str, params: dict | None = None) -> dict:
        r = requests.get(url, headers=self.headers, params=params, timeout=TIMEOUT)
        r.raise_for_status()
        return r.json()

    def create_connect_token(self) -> str:
        r = requests.post(f"{BASE_URL}/connect_token", headers=self.headers, json={}, timeout=TIMEOUT)
        r.raise_for_status()
        return r.json()["accessToken"]

    def get_item(self, item_id: str) -> dict:
        return self._get(f"{BASE_URL}/items/{item_id}")

    def update_item(self, item_id: str) -> dict:
        """Pede à Pluggy para consultar o banco agora (PATCH /items/{id}).

        Volta na hora com status UPDATING; a consulta termina em segundos ou
        minutos, e o resultado aparece em get_item (UPDATED, LOGIN_ERROR...).
        """
        r = requests.patch(f"{BASE_URL}/items/{item_id}", headers=self.headers, json={}, timeout=TIMEOUT)
        r.raise_for_status()
        return r.json()

    def get_accounts(self, item_id: str) -> list[dict]:
        return self._get(f"{BASE_URL}/accounts", {"itemId": item_id}).get("results", [])

    def get_investments(self, item_id: str) -> list[dict]:
        """Investimentos do item (GET /investments, paginado por página)."""
        results: list[dict] = []
        page = 1
        while True:
            data = self._get(f"{BASE_URL}/investments", {"itemId": item_id, "pageSize": 500, "page": page})
            results.extend(data.get("results", []))
            if page >= (data.get("totalPages") or 1):
                return results
            page += 1

    def get_investment_transactions(self, investment_id: str) -> list[dict]:
        """Movimentações de um investimento (GET /investments/{id}/transactions, paginado)."""
        results: list[dict] = []
        page = 1
        while True:
            data = self._get(f"{BASE_URL}/investments/{investment_id}/transactions",
                             {"pageSize": 500, "page": page})
            results.extend(data.get("results", []))
            if page >= (data.get("totalPages") or 1):
                return results
            page += 1

    def get_transactions(
        self, account_id: str, date_from: str | None = None, date_to: str | None = None
    ) -> list[dict]:
        """Todas as transações da conta (GET /v2/transactions, paginação por cursor).

        Sem date_from, traz o histórico completo. O campo `next` da resposta é uma
        query string pronta para a próxima página (já inclui os filtros).
        """
        url = f"{BASE_URL}/v2/transactions"
        params: dict | None = {"accountId": account_id}
        if date_from:
            params["dateFrom"] = date_from
        if date_to:
            params["dateTo"] = date_to

        results: list[dict] = []
        while True:
            data = self._get(url, params)
            results.extend(data.get("results", []))
            if not data.get("next"):
                return results
            url, params = f"{BASE_URL}/v2/transactions{data['next']}", None
