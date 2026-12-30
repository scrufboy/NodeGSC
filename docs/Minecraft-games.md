# Node GSC Minecraft profiles for Windows x64

Import a complete, trusted server folder for one instance. Choose the directory that contains the files below. Node GSC uses the private copy under `game/` as the working directory and selects **installation** backups for all seven profiles. This includes worlds, settings, permissions, runtime, mods and plugins. Treat these backups as private. Stop all writers before importing or restoring.

The adapter builds a foreground command and supplies `stop` through standard input. Wait for confirmed process exit before touching files. There is no batch launcher, Steam install, password argument, automatic license acceptance or user command field. The server software, loaders, plugins and mods remain executable code. Verify their origin and configure them to keep all state inside the imported folder. Header and path checks cannot establish publisher identity or prevent a mod from opening its own sockets.

## Java Edition

Include the version-compatible Windows runtime under `jre/` with `bin/java.exe`, `bin/server/jvm.dll` and `lib/modules`. Use a prepared server distribution with its required libraries already present. Review the [Minecraft EULA](https://www.minecraft.net/en-us/eula) yourself. The adapter reads an existing `eula.txt` containing one active line, `eula=true`. It never creates or changes that file. See [Mojang’s server setup instructions](https://help.minecraft.net/hc/en-us/articles/360058525452-How-to-Setup-a-Minecraft-Java-Edition-Server).

| Profile | Required import and direct Java launch |
| --- | --- |
| MC | Place the [vanilla server](https://www.minecraft.net/en-us/download/server) at `server.jar`. The target is `-jar server.jar nogui`. |
| PaperMC | Place the [Paper server](https://docs.papermc.io/paper/getting-started/) at `paper.jar`. The target is `-jar paper.jar --nogui --nojline`. [Paper documents](https://docs.papermc.io/paper/reference/cli-arguments/) the vanilla-style console option. |
| ForgeMC | Import one installed Forge server with its installer-generated `win_args.txt` in the version directory under `libraries/net/minecraftforge/forge/`. See the [Forge Windows startup example](https://forums.minecraftforge.net/topic/123646-forge-server-wont-work/). |
| NeoForge | Import one [installed NeoForge server](https://docs.neoforged.net/user/docs/server/) with the corresponding file under `libraries/net/neoforged/neoforge/`. |
| ATM10 | Import the prepared [All the Mods 10 server pack](https://www.curseforge.com/minecraft/modpacks/all-the-mods-10) for Minecraft 1.21.1, NeoForge 21.1 and Java 21 with its `config/`, populated `mods/` and libraries. See the [pack team’s setup notes](https://allthemods.github.io/alltheguides/help/server/amp/). |

The bundled runtime runs headless with a 1 GiB initial heap and 4 GiB maximum, or 8 GiB maximum for ATM10. Check available memory before starting. The three loader profiles pass the validated [Java argument file](https://docs.oracle.com/en/java/javase/24/docs/specs/man/java.html) prefixed by `@`, followed by `nogui`. Only the BootstrapLauncher server layout with local module and legacy class paths is supported. Additional versions, missing referenced libraries, unfamiliar options and custom main classes fail closed. Node GSC ignores `user_jvm_args.txt` and startup scripts.

A new Java instance gets `server.properties` once. Existing files remain unchanged. Match `level-name`, `max-players` and `server-port` to the selected world, slots and port (default TCP 25565). Require `server-ip=127.0.0.1`, `online-mode=true`, `enable-query=false` and `enable-rcon=false`. Keep JMX and the management server disabled. Use one unambiguous `key=value` per line. See [property definitions](https://docs.papermc.io/paper/reference/server-properties/) and [console shutdown](https://docs.papermc.io/paper/basic-troubleshooting/).

## Bedrock and PocketMine

Both require owner-configured `server.properties`. Match the same three world, slot and port keys as Java. The default base port is 19132. Reserve TCP and UDP for Bedrock.

**MCBE** runs `bedrock_server.exe` directly. Include `behavior_packs/`, `resource_packs/` and a valid `allowlist.json`. Require `allow-list=true`, `online-mode=true`, `enable-lan-visibility=false` and a matching transport configuration. Leave script debugging disabled. **Bedrock can listen on network interfaces.** An allowlist controls access. It does not restrict the bind address. Skip this profile on a loopback-only host. The [Bedrock setup guide](https://help.minecraft.net/hc/en-us/articles/49914677714957) explains why there is no Java EULA file. See Microsoft’s [network properties](https://learn.microsoft.com/en-us/minecraft/creator/documents/bedrockserver/server-properties?view=minecraft-bedrock-stable) and [allowlist and stop guidance](https://learn.microsoft.com/en-us/minecraft/creator/documents/bedrockserver/getting-started?view=minecraft-bedrock-stable).

For **NetherNet**, explicitly set `transport=nethernet`, `server-port` to the base TCP signaling port and `server-udp-ports` to a single port one higher. Node GSC checks the managed pair and leaves settings in place. A numeric `server-ip` selects a signaling address. The game can open additional UDP sockets. For older RakNet servers, set `server-portv6` one above the base. Bedrock 1.26.66.1 explicitly rejects RakNet clients even when the log says the server has started.

In a Windows test on 1.26.66.1, NetherNet sign-in completed and TCP signaling accepted a loopback connection. UDP 7551 was also open on all interfaces. No gameplay connection tested the configured UDP port. A normal `stop` released all sockets and saved the test world. A separate Bedrock client is still needed to verify joining.

**MCPE** runs `bin/php/php.exe -c bin/php/php.ini PocketMine-MP.phar`. Complete the [PocketMine setup wizard](https://doc.pmmp.io/en/rtfd/basic-usage.html) yourself before importing the [Windows distribution](https://doc.pmmp.io/en/rtfd/installation/installing-manually.html), including `pocketmine.yml`. Require `server-ip=127.0.0.1`, `enable-ipv6=off`, `enable-query=off` and `xbox-auth=on`. Keep RCON disabled. See the [PocketMine property reference](https://apidoc.pmmp.io/d1/d6b/classpocketmine_1_1_server_properties.html) and [PHP configuration switch](https://www.php.net/manual/en/features.commandline.options.php).

## Verification boundary

Run `node --test tests/minecraft-games.test.js` from the Electron project. The tests use temporary inert fixtures under the test directory. They verify launch plans, setup checks, privacy settings and file isolation. Real binaries, effective socket bindings, player joins, shutdown delivery and restored worlds still need an attended pilot for each distribution.
