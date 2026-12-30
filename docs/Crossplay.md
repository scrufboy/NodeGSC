# Valheim Crossplay

Choose **Valheim Crossplay** for a password-protected, unlisted PlayFab server. The Steam-only Valheim profile uses a different connection method. Both use the same dedicated server download. Create a separate instance for each world and reserve two consecutive UDP ports. The defaults are 2456 and 2457.

## Join a session

1. Install the server, set a unique password and start it. Wait for **Waiting for PlayFab** to change to **Join details**. A running process or Steam connection alone cannot confirm a live PlayFab lobby.
2. Open **Join details**. In Valheim, choose **Join Game → Join Code**, enter the current code and supply the password. Get a new code after each restart or relay reconnection.
3. Use the manager’s **Stop** action to save and close the server. On Windows the manager uses a private console to send Ctrl+C and waits for a clean exit.

The [official dedicated server guide](https://www.valheimgame.com/support/a-guide-to-dedicated-servers/) explains why crossplay uses a relay and cannot accept local or loopback IP connections. The relay needs internet access. It does not require router port forwarding. The slot field displays capacity up to 10 players. A missing player count means activity is unknown.

The manager keeps the active code in memory for the current server process. It checks ownership again before copying a code or password. Copying can put sensitive values into clipboard history. Share them privately. Keep the server account private too, since Valheim receives its password as a launch argument.

## Windows verification

Two isolated, unmodded Windows x64 tests each started a new world, waited for an active PlayFab session, stopped cleanly, verified a backup, restored it and relaunched. Each relaunch received a different code and saved a second world generation.

| Test | First active session | After restore | Verified snapshot |
| --- | ---: | ---: | ---: |
| Relay and saves | 70.6 s | 37.5 s | 8 files, 147,555 bytes |
| Manager code detection | 60.1 s | 27.9 s | 8 files, 147,748 bytes |

The second test matched the manager’s code to PlayFab’s active session in memory on both starts, rejected a different process ID and checked the retained logs for leaked codes, passwords, addresses and connection strings. These timings are observations. No client joined during the tests. The player count at registration does not establish a continuously updated roster.

## Optional Windows mod loader

Use a trusted [BepInExPack for Valheim](https://thunderstore.io/c/valheim/p/denikson/BepInExPack_Valheim/) with Windows x64 Doorstop 4 and BepInEx 5.4. In **Mods**, select a local Gale or r2modman profile containing `BepInEx/plugins`. The loader checker looks for `winhttp.dll` and `BepInEx/core` together at the profile root or inside its `BepInExPack_Valheim` subfolder. The core must contain BepInEx, its preloader, Harmony, Cecil and MonoMod dependencies.

Stop the server. Choose **Check loader**, then **Review loader installation**. Confirm **Install trusted loader** only if you trust the source. Loader code and installed plugins run with server permissions on the next start. Structure and hash checks cannot authenticate the publisher.

The installer creates fresh bootstrap settings and copies only approved library names. It refuses to overwrite existing loader settings or enable unmanaged plugins. Refresh the profile and review [individual mods](Mods.md) separately. Updates keep the loader and plugins private to each instance.

Before launching a managed loader, the manager rechecks the server executable, loader and core library hashes, bootstrap settings, preloader entry point and installed plugins. Unexpected patchers or file changes block startup. A core file alone cannot prove the loader is running. Verify startup with a disposable world first. The loader installer was tested with synthetic files. The live crossplay tests did not establish mod compatibility.
