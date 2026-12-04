# Contributing

Open an issue describing the problem or proposed feature before a substantial
change. Use synthetic records when reporting bugs, and read SECURITY.md before
reporting a vulnerability. Do not attach personal activity data, local databases,
credentials, sign-in tokens or unredacted screenshots.

Follow the [manual setup in README.md](README.md#manual-setup-without-docker).
The frontend development and test sections cover contributor workflows. Before proposing a change, run:

```sh
.venv-app/bin/python scripts/check_release.py
.venv-app/bin/python -m pytest -q
npm --prefix frontend audit
npm --prefix frontend run build
npm --prefix frontend run test:e2e
```

On Windows, use `.\.venv-app\Scripts\python.exe` for Python commands.
Install Playwright's Chromium browser as described in the README.

Describe the user-visible change and relevant validation in your pull request.
Keep missing Garmin measurements distinct from zero, preserve demo/live data
separation, and check readability in both light and dark appearance. Update
setup instructions when commands or dependencies change. Regenerate lockfiles
when updating dependencies and include the vendored license when distributing
Garmin MCP. Contributions are provided under the repository's MIT license.

Credential lifecycle changes must preserve fitness records, keep tokens out of
exports and logs, and test disconnect, legacy cleanup and concurrent operations
using synthetic tokens. Validate container changes in Docker and Windows ACL
changes on Windows; passing macOS tests does not verify those environments.
