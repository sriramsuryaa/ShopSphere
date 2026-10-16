-- Runs once on first start of the Postgres container.
-- Database-per-service: each microservice owns its own schema and data.
CREATE DATABASE auth_db;
CREATE DATABASE product_db;
CREATE DATABASE order_db;
CREATE DATABASE payment_db;
