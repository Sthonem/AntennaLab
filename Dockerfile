# --- Stage 1: build the React frontend ---
FROM node:20-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# --- Stage 2: Python backend that also serves the built frontend ---
FROM python:3.12-slim AS backend
WORKDIR /app

COPY requirements-api.txt ./
RUN pip install --no-cache-dir -r requirements-api.txt

COPY engine/ ./engine/
COPY api/ ./api/
COPY report.py ./
COPY export.py ./

# Bring in the compiled frontend so FastAPI can serve it at "/".
COPY --from=frontend /app/frontend/dist ./frontend/dist

# Render (and most PaaS) inject $PORT; default to 8000 for local runs.
ENV PORT=8000
EXPOSE 8000
CMD ["sh", "-c", "uvicorn api.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
