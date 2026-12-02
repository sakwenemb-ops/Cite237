import "dotenv/config";

// Point the app's DB module at the isolated test database before anything imports it.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.PAYMENT_PROVIDER = "mock";
