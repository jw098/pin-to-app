// Adds pinned files and folders to the right-click menu of apps, in Dash to
// Panel and anywhere else that uses GNOME Shell's own app menu.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';
import * as AppMenu from 'resource:///org/gnome/shell/ui/appMenu.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';

// Apps whose launcher was renamed, so that their pins aren't lost.
const RENAMED = {
    'code.desktop': 'com.microsoft.VSCode.desktop',
    'code_code.desktop': 'code_com.microsoft.VSCode.desktop',
};

const PORTAL = 'org.freedesktop.portal.Desktop';
const PORTAL_PATH = '/org/freedesktop/portal/desktop';

// The most of the screen's height that pins can take up before they scroll.
const MAX_HEIGHT = 0.4;

// How long to wait for a drive to say whether a pinned file is still there.
const CHECK_TIMEOUT_MS = 2000;

/** The pins, as {app id: [uri, ...]} in ~/.config/pin-to-app/pins.json. */
class PinList {
    constructor() {
        this._file = Gio.File.new_for_path(GLib.build_filenamev(
            [GLib.get_user_config_dir(), 'pin-to-app', 'pins.json']));
    }

    // Read each time, as the file is tiny and other programs may change it.
    _load() {
        let bytes;
        try {
            [, bytes] = this._file.load_contents(null);
        } catch (e) {
            if (e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                return {};
            throw e;
        }
        const pins = JSON.parse(new TextDecoder().decode(bytes));
        for (const [before, after] of Object.entries(RENAMED)) {
            if (pins[before]) {
                pins[after] = [...new Set([...pins[after] ?? [], ...pins[before]])];
                delete pins[before];
            }
        }
        return pins;
    }

    get(appId) {
        return this._load()[RENAMED[appId] ?? appId] ?? [];
    }

    _change(appId, change) {
        const key = RENAMED[appId] ?? appId;
        const pins = this._load();
        pins[key] = change(pins[key] ?? []);
        if (!pins[key].length)
            delete pins[key];
        GLib.mkdir_with_parents(this._file.get_parent().get_path(), 0o700);
        this._file.replace_contents(
            new TextEncoder().encode(`${JSON.stringify(pins, null, 2)}\n`),
            null, false, Gio.FileCreateFlags.NONE, null);
    }

    add(appId, uris) {
        this._change(appId, old => [...new Set([...old, ...uris])]);
    }

    remove(appId, uri) {
        this._change(appId, old => old.filter(u => u !== uri));
    }
}

/** Names for a menu, with enough of the path to tell apart those that are the same. */
function labels(uris) {
    const paths = uris.map(uri => Gio.File.new_for_uri(uri).get_parse_name().split('/'));
    const label = (path, depth) => {
        const name = path.at(-1) || path.join('/');
        return depth ? `${name} (${path.slice(-1 - depth, -1).join('/') || '/'})` : name;
    };
    return paths.map(path => {
        let depth = 0;
        while (depth < path.length - 1 &&
               paths.some(p => p !== path && label(p, depth) === label(path, depth)))
            depth++;
        return label(path, depth);
    });
}

/** Part of a menu that scrolls when it's too tall. */
class ScrollSection extends PopupMenu.PopupMenuSection {
    constructor() {
        super();
        this.actor = new St.ScrollView({
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.NEVER,
            child: this.box,
        });
        this.actor._delegate = this;
    }

    addMenuItem(item, position) {
        super.addMenuItem(item, position);
        item.connect('key-focus-in',
            () => ensureActorVisibleInScrollView(this.actor, item));
    }

    // Call this once the items are there. The scrollbar takes up space even
    // when it isn't needed, so it's only turned on for a list that is too tall.
    limitHeight(maxHeight) {
        const [, width] = this.box.get_preferred_width(-1);
        const [, height] = this.box.get_preferred_height(width);
        if (height <= maxHeight)
            return;
        const {scaleFactor} = St.ThemeContext.get_for_stage(global.stage);
        this.actor.style = `max-height: ${Math.floor(maxHeight / scaleFactor)}px;`;
        this.actor.vscrollbar_policy = St.PolicyType.AUTOMATIC;
    }
}

export default class PinToAppExtension extends Extension {
    enable() {
        this._pins = new PinList();
        this._sections = new Map();     // Open menu → the section added to it
        this._requests = new Map();     // Open file choosers: signal id → path
        this._injections = new InjectionManager();
        const extension = this;
        this._injections.overrideMethod(AppMenu.AppMenu.prototype, 'open',
            original => function (...args) {
                // The menu must still open if something goes wrong here.
                try {
                    extension._addSection(this);
                } catch (e) {
                    logError(e, 'Pin to app');
                }
                return original.call(this, ...args);
            });
    }

    disable() {
        this._injections.clear();
        this._injections = null;
        // This also runs when the screen locks. Close the file choosers, as
        // nothing would be left to pin what is chosen in them.
        for (const [id, path] of this._requests) {
            Gio.DBus.session.signal_unsubscribe(id);
            Gio.DBus.session.call(PORTAL, path, 'org.freedesktop.portal.Request',
                'Close', null, null, Gio.DBusCallFlags.NONE, -1, null, null);
        }
        this._requests = null;
        for (const section of [...this._sections.values()])
            section.destroy();
        this._sections = null;
        this._pins = null;
    }

    _addSection(menu) {
        this._sections.get(menu)?.destroy();
        const app = menu._app;
        if (!app?.app_info)
            return;

        // GNOME hides a separator at the start of a section, so it goes outside.
        const separator = new PopupMenu.PopupSeparatorMenuItem();
        const section = new PopupMenu.PopupMenuSection();
        this._sections.set(menu, section);
        section.connect('destroy', () => {
            this._sections?.delete(menu);
            separator.destroy();
        });
        // Below the app's own entries, such as "New Window".
        const items = menu._getMenuItems();
        const position = items.indexOf(menu._actionSection) + 1 || items.length;
        menu.addMenuItem(separator, position);
        menu.addMenuItem(section, position + 1);
        this._fill(section, menu, app);
    }

    _fill(section, menu, app) {
        let uris;
        try {
            uris = this._pins.get(app.id);
        } catch (e) {
            this._error('Couldn’t read the pinned files', e);
            return;
        }
        const info = app.app_info;
        if (!uris.length && !info.supports_files() && !info.supports_uris())
            return;

        const pinned = new ScrollSection();
        section.addMenuItem(pinned);
        labels(uris).forEach((label, i) => {
            const item = new PopupMenu.PopupMenuItem(label);
            item.label.x_expand = true;
            // Wrapped rather than cut short, as any part can be what tells it
            // apart from another pin.
            item.label.clutter_text.set({
                line_wrap: true,
                line_wrap_mode: Pango.WrapMode.WORD_CHAR,
                ellipsize: Pango.EllipsizeMode.NONE,
            });
            item.label.style = 'max-width: 20em;';
            const button = new St.Button({
                child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 14}),
                accessible_name: `Unpin ${label}`,
                y_align: Clutter.ActorAlign.CENTER,
            });
            // The row stays until the menu closes. Otherwise the next one would
            // move under the pointer, and a double click would unpin that too.
            const unpin = () => {
                if (this._try('Couldn’t unpin the file',
                    () => this._pins.remove(app.id, uris[i]))) {
                    button.reactive = false;
                    item.setSensitive(false);
                }
            };
            button.connect('clicked', unpin);
            // The keyboard can't reach a button inside a menu item.
            item.connect('key-press-event', (_item, event) => {
                if (![Clutter.KEY_Delete, Clutter.KEY_KP_Delete].includes(event.get_key_symbol()))
                    return Clutter.EVENT_PROPAGATE;
                // Holding the key down must not unpin one after another.
                if (!(event.get_flags() & Clutter.EventFlags.FLAG_REPEATED))
                    unpin();
                return Clutter.EVENT_STOP;
            });
            item.add_child(button);
            item.connect('activate', (_item, event) => this._open(app, uris[i], event));
            pinned.addMenuItem(item);
        });
        const monitor = Main.layoutManager.findMonitorForActor(menu.sourceActor) ??
            Main.layoutManager.primaryMonitor;
        pinned.limitHeight(monitor.height * MAX_HEIGHT);
        section.addAction('Pin a file…', () => this._choose(app, false));
        section.addAction('Pin a folder…', () => this._choose(app, true));
    }

    _open(app, uri, event) {
        const context = global.create_app_launch_context(event?.get_time() ?? 0, -1);
        const file = Gio.File.new_for_uri(uri);
        // A network drive that is down may take minutes to answer, or never do.
        // Don't make GNOME wait for it, and after a while leave it to the app.
        let done = false;
        const finish = check => {
            if (done)
                return;
            done = true;
            this._try('Couldn’t open the pinned file', () => {
                check();
                // GLib would silently start the app without the file.
                if (!app.app_info.supports_uris() && file.get_path() === null)
                    throw new Error(`Connect to ${file.get_parse_name()} in Files first`);
                app.app_info.launch_uris([uri], context);
            });
        };
        const timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, CHECK_TIMEOUT_MS, () => {
            finish(() => {});
            return GLib.SOURCE_REMOVE;
        });
        file.query_info_async(Gio.FILE_ATTRIBUTE_STANDARD_TYPE, Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, null, (_file, result) => {
                if (done)
                    return;
                GLib.source_remove(timeout);
                finish(() => {
                    try {
                        file.query_info_finish(result);
                    } catch (e) {
                        if (e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
                            throw new Error(`${file.get_parse_name()} was moved or deleted`);
                        // Leave anything else, such as missing permission, to the app.
                    }
                });
            });
        Main.overview.hide();
    }

    /** Ask for files with the desktop's own dialog, and pin them. */
    _choose(app, directory) {
        Main.overview.hide();
        const bus = Gio.DBus.session;
        const token = `pin_to_app_${GLib.random_int()}`;
        const sender = bus.get_unique_name().slice(1).replaceAll('.', '_');
        const path = `${PORTAL_PATH}/request/${sender}/${token}`;
        const id = bus.signal_subscribe(PORTAL, 'org.freedesktop.portal.Request',
            'Response', path, null,
            Gio.DBusSignalFlags.NONE, (_bus, _sender, _path, _iface, _signal, params) => {
                this._finish(id);
                const [response, results] = params.recursiveUnpack();
                if (response === 0 && results.uris?.length) {
                    this._try('Couldn’t pin the file',
                        () => this._pins.add(app.id, results.uris));
                }
            });
        this._requests.set(id, path);

        const what = directory ? 'folders' : 'files';
        bus.call(PORTAL, PORTAL_PATH, 'org.freedesktop.portal.FileChooser', 'OpenFile',
            new GLib.Variant('(ssa{sv})', ['', `Pin ${what} to ${app.get_name()}`, {
                handle_token: new GLib.Variant('s', token),
                accept_label: new GLib.Variant('s', 'Pin'),
                multiple: new GLib.Variant('b', true),
                directory: new GLib.Variant('b', directory),
            }]), null, Gio.DBusCallFlags.NONE, -1, null, (_bus, result) => {
                try {
                    bus.call_finish(result);
                } catch (e) {
                    if (this._finish(id))
                        this._error('Couldn’t show the file chooser', e);
                }
            });
    }

    _finish(id) {
        if (!this._requests?.delete(id))
            return false;
        Gio.DBus.session.signal_unsubscribe(id);
        return true;
    }

    _try(message, action) {
        try {
            action();
            return true;
        } catch (e) {
            this._error(message, e);
            return false;
        }
    }

    _error(message, e) {
        logError(e, 'Pin to app');
        Main.notifyError(message, e.message);
    }
}
