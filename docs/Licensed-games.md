# Configured Windows installations

All three profiles require a licensed, trusted installation, previously configured and stopped. They are experimental. Only file and argument tests have run. Use a fresh instance. Test a final save, child process exit, backup and restore before scheduling a restart.

## Farming Simulator 22 and 25

Use a standalone server installation activated for your account on the target host. Copy only that installation and a dedicated server profile into a separate staging folder. Keep the x64 directory and place the profile under ServerProfile. That directory must contain gameSettings.xml and dedicated_server/dedicatedServerConfig.xml. Review the [game port and profile settings](https://www.redswitches.com/blog/how-to-set-up-a-farming-simulator-25-server/). Match the game port, slots and chosen save to the existing configuration. Disable competing auto-start mechanisms and avoid running a second web panel against the same files.

The two game executables have separate launch arguments for [FS22](https://forum.giants-software.com/viewtopic.php?t=188038) and [FS25](https://forum.giants-software.com/viewtopic.php?p=1629067). The instance requests a private profile and server mode. It does not install the GIANTS web service, elevate privileges, supply a key or control its web panel. A build requiring an attached web service or interactive activation may be unsuitable. Check license, path and console shutdown behavior in an isolated run. A Ctrl+C request is not proof of a successful save.

## SCP Secret Laboratory

Use a prepared [LocalAdmin](https://github.com/northwood-studios/LocalAdmin-V2) folder alongside SCPSL.exe. Complete the initial setup yourself. Require [local configuration storage](https://renode.space/blog/scp-secret-laboratory-server-guide) with gamedir_for_configs set to true in hoster_policy.txt. Include AppData/config/PORT/config_localadmin.txt and config_gameplay.txt for the selected port. Use the real number in place of PORT. Review privacy and capacity yourself. The manager targets LocalAdmin's [exit command](https://help.bisecthosting.com/hc/en-us/articles/41631109085211-SCP-Secret-Laboratory-Console-Commands). Confirm that the managed game has also exited.

All installed software and private settings inside the instance are part of the backup. Files outside it are excluded. Never publish these backup files.
