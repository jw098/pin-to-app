# Pin to app

Windows-style "pin file to program" for Ubuntu (GNOME). Pin a file from the
Files app, and it appears when you right-click its default program in the dock.

## Install

1. Check that Python can use GNOME's libraries. This should print `ok`:

   ```bash
   /usr/bin/python3 -c "from gi.repository import Gio; print('ok')"
   ```

   If it doesn't, run `sudo apt install python3-gi`.

2. From this folder, copy the script to where Files looks for scripts:

   ```bash
   install -D -m 755 "Pin to app" ~/.local/share/nautilus/scripts/"Pin to app"
   ```

## Use

- **Pin:** in Files, right-click a file and choose **Scripts > Pin to app**.
- **Open:** right-click the program in the dock and click the file's name.
- **Unpin:** choose **Scripts > Pin to app** on the same file again.

Changes take about 5 seconds to reach the dock. You don't need to log out.

The **Unpin** entry in the dock's own menu removes the whole program from the
dock, not your file.

## How it works

The script copies the program's launcher (`.desktop` file) to
`~/.local/share/applications`, or updates the copy already there, and adds a
menu entry that opens your file. It doesn't change the pinned file or the
system's original launcher.

## Limits

- Files are pinned only to their default program.
- Moving or renaming a file breaks its pin.
- The local launcher copy doesn't pick up later updates to the original, and it
  stays after the last pin is removed.
- If you pin or unpin while the program is open, its dock icon stops showing it
  as running until you close and reopen it.

Tested on Ubuntu 24.04 (GNOME 46) with regular and Flatpak versions of Text
Editor. Snap apps are untested.

## Remove a pin by hand

Do this if the file was moved, renamed or deleted:

1. Open the program's `.desktop` file in `~/.local/share/applications`.
2. Delete the `[Desktop Action pin-...]` section that has your file's name.
3. Delete the matching `pin-...;` from the `Actions=` line.
4. Log out and back in if the pin still shows in the dock.

To remove all of a program's pins, delete its `.desktop` file from that folder.
This also removes any other changes you made to that launcher, for example in
MenuLibre.

## Uninstall

Unpin your files first, because pins stay after the script is gone. Then run:

```bash
rm ~/.local/share/nautilus/scripts/"Pin to app"
```
