import ael
import ael.ref

ael.Decision("isolated_database_testing") {
    title = "Isolated database tests for models"
    statement = "Run model tests through Domain and Drizzle on isolated databases."
    description = "Test local D1 and disposable PostgreSQL. See the testing roadmap."
    rationale = "Mocks cannot prove scoped uniqueness or stale write rejection."
    governs = [ref.component("db"), ref.component("tenancy")]
    rejected_alternatives = {
        fake_sql_engine = "A fake can hide adapter differences."
    }
}
