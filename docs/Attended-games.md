# Windows servers requiring an operator

These profiles are experimental. Use the desktop in an attended Windows session. A trusted, prepared Windows dedicated server must be available locally. Stop the original before importing. Confirm the game's own license requirements, privacy, firewall exposure and save locations. The manager does not create firewall rules. Ports and capacity shown here are planning values unless the adapter applies or validates them.

### Local control

Select **Start** on the desktop. Use the game window to save and close the server. Wait for Node GSC to observe the exit before closing the manager. Operator mode has no unattended sign-in launch, Discord start, automatic restart or schedule. An app exit while a game is still running can fail. Verify the game is stopped before logging off Windows.

- [Heat](https://steamcommunity.com/sharedfiles/filedetails/?id=1640027839) and [Reign of Kings](https://steamcommunity.com/sharedfiles/filedetails/?id=406318745) each use their own Server.exe with the correct Heat.exe or ROK.exe. First complete the original server configuration in a private directory. In Configuration/ConsoleSettings.cfg disable autoUpdate and set autoRestartTime to zero. Turn off remote consoles, crash restart, update tools and script hooks. Match portNumber in Configuration/ServerSettings.cfg. Account for the separate ping and async ports. Ensure the actual save stays inside the game folder. Node GSC uses a [Windows job](Launcher-job.md) to wait for the launcher and its game child. If the monitor fails, inspect the process lock before doing anything else.
- [RuneScape Dragonwilds and Echoes of Elysium](World-games.md) use a native server window. Check server configurations, file permissions and visibility before running. The game may publish its own listing.

### External saves

The following three profiles can write outside the installation. Use a dedicated Windows account, keep the original manager stopped and make a separate private backup with the game’s own tools. Node GSC disables its own backup and restore controls and blocks simultaneous managed starts of the same title. It cannot detect every outside writer.

- [ASKA](https://steamdb.info/app/3246670/config/) uses the [Windows properties argument](https://steamcommunity.com/sharedfiles/filedetails/?id=3388116570) and an existing server properties.txt. Set a separate save ID. Check [save placement](https://help.bisecthosting.com/hc/en-us/articles/40451088402843-How-to-Upload-a-Save-to-an-ASKA-Server) before the first start. Do not reuse a live account's active save.
- [The Riftbreaker](https://www.exorstudios.com/blog/rb-dedicated-setup) starts the [native server](https://steamdb.info/depot/4114031/) from bin with config.cfg and its operator interface. Review the session and start hosting from the game window. The app does not choose an existing save or start the command-line mode.
- [Dragonhold](https://hyperdc.com/guides/products/dragonhold-server) uses the shipping server, prepared Game.ini, device authentication, ServerConfig and a consecutive game and query port. No EOS credentials are supplied. A server that requires separate login parameters may not register. Confirm the lobby and save files on the host before use.

No live server tests have yet been completed for these profiles. A process start does not establish that the server is ready for connections.
