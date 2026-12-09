import os

# Tests must never touch the committed demo store.
os.environ["MEDCONTEXT_GRAPH_PATH"] = ":memory:"

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c
