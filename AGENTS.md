# Effect

This project uses Effect for the Alchemy stack and the experimental Worker adapter. Before writing Effect code, read `node_modules/effect/AGENTS.md` completely. Use the linked examples and the installed sources in `node_modules/effect/src` for the version in the lockfile.

# Verification

Keep frozen benchmark inputs and submissions intact. Use a fresh output directory for a new trial. Check the selected application from the repository root with `npm run -s bench -- verify --app <name> --json`. The Effect CRM experiment has its own checks under `experiments/dx-02`.
