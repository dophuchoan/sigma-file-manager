# Custom fork releases (dophuchoan/sigma-file-manager)

The in-app updater in this custom build checks GitHub releases of
**dophuchoan/sigma-file-manager**, not the upstream repo. If the fork has no
releases yet, the update check quietly reports "no update".

## Version scheme

Custom builds use `<next-patch>-custom.<build>` on top of the upstream base:

- Upstream base: `2.3.0`
- Custom build 19 (this build): `2.3.1-custom.19`
- Next custom build: `2.3.1-custom.20`, then `.21`, and so on
- When rebasing onto a newer upstream, e.g. `2.4.0`, switch to
  `2.4.1-custom.<build>` and keep the build number increasing.

This ordering means every custom build upgrades stock `2.3.0` and the
previous custom build. The MSIX bundle version maps the custom build number to the fourth
numeric part (`2.3.1-custom.19` -> `2.3.1.19`), which keeps the
required numeric quad format and increases with every custom build.
`scripts/patch-tauri-windows-bundle.js` patches the bundler's
version conversion to do this; without it MakeAppx rejects the
prerelease string.

The version lives in `package.json`; run `npm run sync-version` to propagate
it to the Cargo manifests (the Windows build script already does this).

## Publishing a release

1. Bump `version` in `package.json` (e.g. `2.3.1-custom.20`), run
   `npm run sync-version`, commit, and push the branch.
2. Build on Windows: `npm run tauri:windows:build`.
3. Prepare the assets the updater looks for. Asset **names matter**:
   - Installed copies are offered the first `.exe` asset whose name contains
     `setup` (or `nsis`), e.g.
     `Sigma-File-Manager-2.3.1-custom.20-windows-setup.exe`.
     Build it with the NSIS bundle target, or rename the installer to match.
   - Portable copies are offered the asset ending in
     `-windows-portable.zip`, e.g.
     `Sigma-File-Manager-2.3.1-custom.20-windows-portable.zip`
     containing the portable exe.
   - MSIX (sideloaded custom) copies are offered the `.msixbundle` asset,
     e.g. `Sigma-File-Manager-2.3.1-custom.20-windows.msixbundle`. Attach it
     to every release, or MSIX copies will not see the update.
4. Create a GitHub release on **dophuchoan/sigma-file-manager** with tag
   `v2.3.1-custom.20` (the `v` prefix and the exact version string matter;
   draft releases are ignored by the updater).
5. Attach the setup exe and/or portable zip from step 3 and publish.

Users on the previous custom build then get the update prompt automatically
(auto-check) or via Settings → General → App updates → Check for updates.
