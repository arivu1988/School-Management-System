const { runMigrations } = require("./scripts/migrate");

runMigrations().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
