# Releasing

Releases are automatic. Nobody tags, writes the changelog, or creates a release by hand.

1. Every push to `main` updates one release pull request, titled `chore: release X.Y.Z`.
   [Release Please](https://github.com/googleapis/release-please) computes the version
   from Conventional Commit titles (`feat` is minor, `fix` is patch, `!` is major) and
   writes `CHANGELOG.md`. A `Release-As: X.Y.Z` footer in a commit sets the next version,
   as it did for 1.0.0.
2. Merging the release pull request tags `vX.Y.Z` as the release App and creates a draft
   GitHub release.
3. The tag starts `release.yml` on exactly that commit. It waits for `main`'s CI run on
   that commit and stops unless it passed, then builds the container image
   for Intel and ARM processors, starts each and checks it reports the tagged version, and pushes them to
   `ghcr.io/mikejhill/waymark` as `X.Y.Z` and `latest` with a provenance attestation,
   attaches the API contract, `openapi.json`, and publishes the release. Where
   `ANDROID_RELEASES` is `true`, it also builds, signs, and attaches the Android app.
4. The release then has [codapact-waymark](https://github.com/mikejhill/codapact-waymark) look at its
   contract, which that repository also does once a day by itself. If the API changed, it generates the command line client and its
   agent skill again, tests them against that release's image, and publishes them.

The release pull request passes the same required checks as any other, so it can be
merged as soon as it is green.

## Setup

The release identity is the `mikejhill-release` GitHub App:

- Repository variable `RELEASE_APP_CLIENT_ID` holds its client ID.
- Secret `RELEASE_APP_PRIVATE_KEY` lives in the `main` environment, whose deployment
  branches are limited to `main`.
- Optional variable `RELEASE_AUTO_MERGE=true` lets the release pull request merge
  itself when checks pass.

### The Android app's key

Android installs an update only if it is signed with the key of the version before. If the key is lost,
everyone has to remove the app and install it anew, so keep a copy of it outside GitHub.

| Where                                               | Name                         | Holds                                          |
| --------------------------------------------------- | ---------------------------- | ---------------------------------------------- |
| Environment `android-release`, limited to `v*` tags | `WAYMARK_KEYSTORE_BASE64`    | The keystore, as Base64                        |
|                                                     | `WAYMARK_KEYSTORE_PASSWORD`  | Its password                                   |
|                                                     | `WAYMARK_KEY_ALIAS`          | The name of the key in it                      |
|                                                     | `WAYMARK_KEY_PASSWORD`       | The key's password                             |
| Repository variables                                | `ANDROID_CERTIFICATE_SHA256` | The certificate's digest, checked each release |
|                                                     | `ANDROID_RELEASES`           | `true` once all of the above is there          |

## Recovery

If publishing fails after the tag exists, rerun it from the tag:

```powershell
gh workflow run release.yml --ref vX.Y.Z
```

If it stopped because CI failed for a temporary reason, rerun CI's failed jobs, then the
release's. If the commit has no CI run, start one first with
`gh workflow run ci.yml --ref vX.Y.Z`.

A recovery run never creates a tag or a release. A defect in the tagged source needs a
new patch release.
