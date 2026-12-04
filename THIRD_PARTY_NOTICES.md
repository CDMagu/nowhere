# Third-party notices

## Garmin MCP

The source in `vendor/garmin_mcp/` comes from
[Taxuspt/garmin_mcp](https://github.com/Taxuspt/garmin_mcp), revision
`cfc5d799ab0f165e837f1188a1d093c65838aaf7`.

It is licensed under the MIT license, copyright Alexandre Domingues.
Its original license is preserved in [vendor/garmin_mcp/LICENSE](vendor/garmin_mcp/LICENSE).
The authentication CLI has an app-specific `--no-base64` option to suppress
redundant credential output. The app invokes this vendored CLI explicitly during
authentication. Other Python source files are unchanged. Package metadata uses local version
`0.1.0+nowhere.1` and requires `garminconnect==0.3.17` to match the application's
locked dependencies. An upstream README installation example was generalised to remove a personal
computer path. A notice distinguishes upstream setup from this app, and references
to files absent from the vendored subset are clarified. The included upstream README describes that project;
use the root README and SETUP guide for nowhere instructions.

## Other dependencies

Python and JavaScript dependencies retain their respective licenses.
Their exact installed versions are recorded in `backend/requirements-lock.txt`
and `frontend/package-lock.json`. License information is available in each
package's distribution and upstream repository. The root license applies to
this application's original code, not to third-party components or Garmin's
services, names or trademarks.
