# Valheim profile review and update alerts

For a fresh desktop instance with a trusted BepInEx 5.4 profile, select **Review loader, plugins and patchers**. Review every managed DLL before confirming. The installer copies those assemblies and the loader together. It skips configuration, credentials and startup scripts. The manager checks the approved set at launch. For individual package updates, use the standard loader and package workflow below.

For the Windows service, use the [staged profile workflow](../service/README.md). The service checks linked profiles while the dashboard is closed.

1. In Gale or r2modman, download the desired package versions to a Valheim profile. On your Valheim server, click **Manage mods**. Under **Manage add-ons**, click **Choose profile** and select that profile’s top-level folder. It should contain `BepInEx/plugins`.
2. Review the package names, versions and dependencies. **Installed** is the version recorded when the manager last verified a package. **Staged** comes from the local profile. **Available** comes from the optional Thunderstore check.
3. Choose individual packages or **Select all updates**. Batch selection leaves new packages unchecked. Review required dependencies and explicitly include any additions. Disabled, pinned, edited, unmanaged or conflicting packages cannot be overwritten.
4. Stop the instance. Confirm that the selected packages are trusted and compatible with a dedicated server, then choose **Apply approved**. Add-ons are executable code. Installing them copies bytes without loading assemblies. A subsequent server launch can run that code with server permissions.
5. Check the BepInEx loader and enable it separately before launch. A detected core file alone does not verify that the loader is active, compatible or current. The package operation does not install a loader, change its bootstrap settings or restart a server.

The profile reader accepts both YAML and JSON lists in r2modman’s `mods.yml`. A package must be explicitly enabled when a list is present. Large mod files stream in blocks of at most 1 MiB. Each file is limited to 512 MiB and the combined source and installed review is limited to 4 GiB.

## Scope and safeguards

[Gale documents the same extraction layout as r2modman](https://github.com/Kesomannen/gale/wiki/Making-mods-for-Gale) and shares cached files through hard links. The importer reads source files through checked handles and writes new, independent server files. It rejects symbolic links, junctions and shared destination package files. Profile metadata comes from [Thunderstore package manifests](https://wiki.thunderstore.io/mods/creating-a-package). The importer checks package identity and numeric versions, honors r2modman enabled flags and recognizes disabled file suffixes. It skips ambiguous or absent manifests. Some manually installed, repackaged and nonstandard packages need separate review.

Only DLLs and selected asset formats within package directories are eligible. Configuration, scripts, documentation, game worlds, patchers and root bootstraps stay outside the copy. The importer protects reserved packages and existing unmanaged files. Use a LocalOnly prefix on packages that should stay outside automated updates. It checks declared dependencies against managed versions and the approved selection. A newer numeric version does not guarantee game or mod compatibility.

The manager checks a fresh review digest, stages and hashes each file, rechecks the profile and destination, and verifies the replacement folders. Failed switches roll back in reverse order. If recovery cannot be verified, the instance remains locked. Preserve the switch folder and review the previous and new trees before any manual recovery. The transaction protects the selected plugin folders only. Keep an independent world backup before testing new server-side code.

## Align an installed Valheim slot limit

If the manager already shows the desired player limit but Azumatt MaxPlayerCount still has the old value, stop that server and open **Mods**. Review the linked profile. The comparison uses the server's installed package receipt, DLL and existing settings. It never imports a client configuration.

1. Compare the two saved values under **Azumatt MaxPlayerCount**. Leave package updates unselected.
2. Approve the specific change and choose **Apply slot limit**. The manager rechecks the stopped state, server revision and files before applying the change.
3. If another editor changed the settings, refresh and compare again. After a successful readback, start the server to apply the saved value.

This operation requires a managed installation. The manager permits 1–64 slots for the Steam profile and 1–10 for Crossplay. A successful save establishes the configured values. Confirm actual player admission separately.

## Opt-in monitoring

After reviewing a profile, select **Remember profile and alert admins about updates** to save the local profile link. The manager can review files and send alerts while the game is running. Only a stopped server can apply changes. The watcher reads package receipts and manifests while the server runs. It requests the [public Valheim package index](https://thunderstore.io/c/valheim/api/v1/package-listing-index/) and its metadata chunks from Thunderstore’s CDN. It sends no profile paths, installed package list, game credentials or account data in the request. As with any network request, the remote service can see the connection’s public IP address.

Automatic checks reuse catalog data for 30 minutes. Manual checks respect a five-minute cache and failed requests back off for ten minutes. When offline, the watcher still reports local version changes and labels the catalog as unavailable. Notifications distinguish a newer upstream release from a local update ready for review. No scheduled check downloads a mod, applies a package or restarts a game.
