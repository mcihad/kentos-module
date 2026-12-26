# Adapt: the folder of the application, here app, and its start command in CMD.
# The last image contains Python 3.13, so the packages are installed with the same version.
FROM python:3.13-slim-trixie AS build
WORKDIR /app
COPY requirements.txt ./
RUN pip install --no-cache-dir --target=/packages -r requirements.txt
COPY app ./app
# Nothing can be written while the application runs, so it is compiled now.
RUN python -m compileall -q app

FROM gcr.io/distroless/python3-debian13:nonroot
WORKDIR /app
ENV PYTHONPATH=/packages PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY --from=build /packages /packages
COPY --from=build /app/app ./app
# This image starts python by itself, so only the arguments of python stand here.
CMD ["-m", "uvicorn", "app.main:app", "--host=0.0.0.0", "--port=8080"]
