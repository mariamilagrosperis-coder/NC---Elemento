import "dotenv/config";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/elemento_nc_test";
process.env.APP_ENV = "test";
process.env.MAIL_PROVIDER = "log";
