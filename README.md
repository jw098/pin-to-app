# Pin to app

Windows-style "pin file to program" for Ubuntu (GNOME). Pin a file from the
Files app, and it appears when you right-click its default program in the dock.
You can also pin folders and files to VS Code.

## Install the script

To pin from the dock instead, see
[the extension](#prototype-pin-from-the-dock).

1. Check that Python can use GNOME's libraries. This should print `ok`:

   ```bash
   /usr/bin/python3 -c "from gi.repository import Gio; print('ok')"
   ```

   If it doesn't, run `sudo apt install python3-gi`.

2. From this folder, copy the script to where Files looks for scripts:

   ```bash
   install -D -m 755 "Pin to app" ~/.local/share/nautilus/scripts/"Pin to app"
   ```

3. Optional: to add **Pin to VS Code**, install a second copy under that name.
   The script checks its own name to decide where to pin:

   ```bash
   install -D -m 755 "Pin to app" ~/.local/share/nautilus/scripts/"Pin to VS Code"
   ```

To update the script, run `git pull` and repeat the install commands you used.

## Use

- **Pin:** in Files, right-click a file and choose **Scripts > Pin to app**.
- **Open:** right-click the program in the dock and click the file's name.
- **Unpin:** choose **Scripts > Pin to app** on the same file again.

**Pin to VS Code** works the same way, but always pins to VS Code. Use it for
folders, which **Pin to app** normally pins to Files.

Changes take about 5 seconds to reach the dock. You don't need to log out.

The **Unpin** entry in the dock's own menu removes the whole program from the
dock, not your file.

## Prototype: pin from the dock

`extension/` has a GNOME Shell extension that adds **Pin a file…** and **Pin a
folder…** to the right-click menu of every app that can open files. Pins open
with that app, whatever the default is. Click the ✕ next to a pin to remove it,
or press Delete while it's selected.

It works with [Dash to Panel](https://github.com/home-sweet-gnome/dash-to-panel)
and GNOME's own dash, but not yet with the standard Ubuntu dock. It works on
GNOME 46, 50 and 51, as in Ubuntu 24.04, 26.04 and 26.10. To install it, run
this from this folder:

```bash
mkdir -p ~/.local/share/gnome-shell/extensions && cp -r extension/pin-to-app@jw098 ~/.local/share/gnome-shell/extensions/
```

Log out and back in, then turn it on:

```bash
gnome-extensions enable pin-to-app@jw098
```

It doesn't change any launchers. Its pins are in
`~/.config/pin-to-app/pins.json`, separate from the pins made by the script.

### Update the extension

Run `git pull`, repeat the copy command above, then log out and back in. Your
pins are kept.

### Uninstall the extension

```bash
gnome-extensions disable pin-to-app@jw098
```

```bash
rm -r ~/.local/share/gnome-shell/extensions/pin-to-app@jw098
```

Your list of pins is kept in case you reinstall. To delete it too:

```bash
rm -r ~/.config/pin-to-app
```

The rest of this page is about the script.

## How it works

The script copies the program's launcher (`.desktop` file) to
`~/.local/share/applications`, or updates the copy already there, and adds a
menu entry that opens your file. It doesn't change the pinned file or the
system's original launcher.

## Limits

- Files are pinned only to their default program or VS Code.
- Moving or renaming a file breaks its pin.
- While a program has pins, its local launcher copy doesn't pick up updates to
  the original. Removing the last pin deletes the copy, unless you changed
  something else in it, for example in MenuLibre.
- If an update moves a program's files, its pins disappear from the dock until
  you next pin something to that program.
- If you pin or unpin while the program is open, its dock icon stops showing it
  as running until you close and reopen it.

Tested on Ubuntu 24.04 (GNOME 46) with regular and Flatpak versions of Text
Editor, and with the `.deb` version of VS Code. Pinning and unpinning were also
checked on Ubuntu 26.04 and 26.10. Snap apps are untested.

## Remove a pin by hand

Do this if the file was moved, renamed or deleted:

1. Open the program's `.desktop` file in `~/.local/share/applications`.
2. Delete the `[Desktop Action pin-...]` section that has your file's name.
3. Delete the matching `pin-...;` from the `Actions=` line.
4. Log out and back in if the pin still shows in the dock.

To remove all of a program's pins, delete its `.desktop` file from that folder.
This also removes any other changes you made to that launcher, for example in
MenuLibre.

## Uninstall the script

Unpin your files first, because pins stay after the script is gone. Then run:

```bash
rm -f ~/.local/share/nautilus/scripts/"Pin to app" ~/.local/share/nautilus/scripts/"Pin to VS Code"
```
