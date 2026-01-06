import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

const MPRIS_INTERFACE = `
<node>
  <interface name="org.mpris.MediaPlayer2.Player">
    <method name="PlayPause"/>
    <method name="Next"/>
    <method name="Previous"/>
    <property name="Metadata" type="a{sv}" access="read"/>
    <property name="PlaybackStatus" type="s" access="read"/>
  </interface>
</node>`;

interface PlayerMetadata {
  title?: string;
  artist?: string;
  album?: string;
  artUrl?: string;
  playerName?: string;
}

class MediaPlayer {
  private _proxy: Gio.DBusProxy | null = null;
  private _propertiesProxy: Gio.DBusProxy | null = null;
  private _signalId: number | null = null;
  private _busName: string;
  private _onChange: () => void;

  constructor(busName: string, onChange: () => void) {
    this._busName = busName;
    this._onChange = onChange;
  }

  async initialize(): Promise<void> {
    try {
      const nodeInfo = Gio.DBusNodeInfo.new_for_xml(MPRIS_INTERFACE);
      this._proxy = await new Promise((resolve, reject) => {
        Gio.DBusProxy.new(
          Gio.DBus.session,
          Gio.DBusProxyFlags.NONE,
          nodeInfo.interfaces[0] ?? null,
          this._busName,
          '/org/mpris/MediaPlayer2',
          'org.mpris.MediaPlayer2.Player',
          null,
          (source, result) => {
            try {
              const proxy = Gio.DBusProxy.new_finish(result);
              resolve(proxy);
            } catch (e) {
              reject(e);
            }
          }
        );
      });

      this._propertiesProxy = await new Promise((resolve, reject) => {
        Gio.DBusProxy.new(
          Gio.DBus.session,
          Gio.DBusProxyFlags.NONE,
          null,
          this._busName,
          '/org/mpris/MediaPlayer2',
          'org.freedesktop.DBus.Properties',
          null,
          (source, result) => {
            try {
              const proxy = Gio.DBusProxy.new_finish(result);
              resolve(proxy);
            } catch (e) {
              reject(e);
            }
          }
        );
      });

      this._signalId = this._propertiesProxy.connect('g-properties-changed', () => {
        this._onChange();
      });
    } catch (e) {
      console.error(`Failed to initialize media player: ${e}`);
    }
  }

  getMetadata(): PlayerMetadata {
    if (!this._proxy) return {};

    const metadata = this._proxy.get_cached_property('Metadata');
    if (!metadata) return {};

    const metadataDict = metadata.deep_unpack() as Record<string, any>;

    const title = metadataDict['xesam:title']?.unpack() as string | undefined;
    const artist = metadataDict['xesam:artist']?.deep_unpack()?.[0] as string | undefined;
    const album = metadataDict['xesam:album']?.unpack() as string | undefined;
    const artUrl = metadataDict['mpris:artUrl']?.unpack() as string | undefined;

    const playerName = this._busName.split('.').pop() ?? '';

    return {
      title,
      artist,
      album,
      artUrl,
      playerName: playerName.toLowerCase(),
    };
  }

  getPlaybackStatus(): string {
    if (!this._proxy) return 'Stopped';
    const status = this._proxy.get_cached_property('PlaybackStatus');
    return status?.unpack() as string ?? 'Stopped';
  }

  playPause(): void {
    this._proxy?.call('PlayPause', null, Gio.DBusCallFlags.NONE, -1, null, null);
  }

  next(): void {
    this._proxy?.call('Next', null, Gio.DBusCallFlags.NONE, -1, null, null);
  }

  previous(): void {
    this._proxy?.call('Previous', null, Gio.DBusCallFlags.NONE, -1, null, null);
  }

  destroy(): void {
    if (this._signalId && this._propertiesProxy) {
      this._propertiesProxy.disconnect(this._signalId);
    }
    this._proxy = null;
    this._propertiesProxy = null;
  }
}

export default class MediaControlsExtension extends Extension {
  private _indicator: PanelMenu.Button | null = null;
  private _icon: St.Icon | null = null;
  private _label: St.Label | null = null;
  private _albumArt: St.Bin | null = null;
  private _playPauseButton: St.Button | null = null;
  private _player: MediaPlayer | null = null;
  private _nameOwnerChangedSignal: number | null = null;

  override enable() {
    console.log(`Enabling ${this.metadata.name}`);

    this._indicator = new PanelMenu.Button(0.0, this.metadata.name, false);

    const box = new St.BoxLayout({ style_class: 'panel-status-menu-box' });

    this._icon = new St.Icon({
      icon_name: 'audio-x-generic-symbolic',
      style_class: 'system-status-icon',
    });
    box.add_child(this._icon);

    this._label = new St.Label({
      text: 'Nenhuma música tocando',
      y_align: Clutter.ActorAlign.CENTER,
    });
    box.add_child(this._label);

    this._indicator.add_child(box);

    this._buildMenu();
    this._watchMediaPlayers();

    Main.panel.addToStatusArea(this.uuid, this._indicator);
  }

  private _buildMenu(): void {
    if (!this._indicator) return;

    const albumArtContainer = new St.BoxLayout({
      vertical: true,
      style_class: 'album-art-container',
      style: 'padding: 10px;',
    });

    this._albumArt = new St.Bin({
      style: 'width: 200px; height: 200px; background-color: #2a2a2a; border-radius: 8px;',
    });
    albumArtContainer.add_child(this._albumArt);

    const menuItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
    menuItem.add_child(albumArtContainer);
    this._indicator.menu.addMenuItem(menuItem);

    const controlsBox = new St.BoxLayout({
      style_class: 'media-controls-box',
      style: 'padding: 10px; spacing: 10px;',
      x_align: Clutter.ActorAlign.CENTER,
    });

    const prevButton = new St.Button({
      style_class: 'media-control-button',
      child: new St.Icon({ icon_name: 'media-skip-backward-symbolic' }),
    });
    prevButton.connect('clicked', () => this._player?.previous());
    controlsBox.add_child(prevButton);

    this._playPauseButton = new St.Button({
      style_class: 'media-control-button',
      child: new St.Icon({ icon_name: 'media-playback-pause-symbolic' }),
    });
    this._playPauseButton.connect('clicked', () => this._player?.playPause());
    controlsBox.add_child(this._playPauseButton);

    const nextButton = new St.Button({
      style_class: 'media-control-button',
      child: new St.Icon({ icon_name: 'media-skip-forward-symbolic' }),
    });
    nextButton.connect('clicked', () => this._player?.next());
    controlsBox.add_child(nextButton);

    const controlsMenuItem = new PopupMenu.PopupBaseMenuItem({ reactive: false });
    controlsMenuItem.add_child(controlsBox);
    this._indicator.menu.addMenuItem(controlsMenuItem);
  }

  private _watchMediaPlayers(): void {
    // Procura players existentes
    Gio.DBus.session.call(
      'org.freedesktop.DBus',
      '/org/freedesktop/DBus',
      'org.freedesktop.DBus',
      'ListNames',
      null,
      GLib.VariantType.new('(as)'),
      Gio.DBusCallFlags.NONE,
      -1,
      null,
      (connection, result) => {
        try {
          const reply = connection?.call_finish(result);
          const names = reply?.get_child_value(0).get_strv() ?? [];

          const mprisPlayers = names.filter((name) => name.startsWith('org.mpris.MediaPlayer2.'));

          if (mprisPlayers.length > 0) {
            this._connectToPlayer(mprisPlayers[0] ?? '');
          }
        } catch (e) {
          console.error(`Failed to list DBus names: ${e}`);
        }
      }
    );

    // Monitora novos players
    this._nameOwnerChangedSignal = Gio.DBus.session.signal_subscribe(
      'org.freedesktop.DBus',
      'org.freedesktop.DBus',
      'NameOwnerChanged',
      '/org/freedesktop/DBus',
      null,
      Gio.DBusSignalFlags.NONE,
      (_connection, _sender, _path, _interface, _signal, params) => {
        const [name, _oldOwner, newOwner] = params.deep_unpack() as [string, string, string];

        // Se um novo player MPRIS apareceu
        if (name.startsWith('org.mpris.MediaPlayer2.') && newOwner) {
          console.log(`New MPRIS player detected: ${name}`);
          this._connectToPlayer(name);
        }
      }
    );
  }

  private async _connectToPlayer(busName: string): Promise<void> {
    this._player?.destroy();

    this._player = new MediaPlayer(busName, () => this._updateUI());
    await this._player.initialize();

    this._updateUI();
  }

  private _updateUI(): void {
    if (!this._player) return;

    const metadata = this._player.getMetadata();
    const status = this._player.getPlaybackStatus();

    if (metadata.title) {
      const displayText = metadata.artist
        ? `${metadata.artist} - ${metadata.title}`
        : metadata.title;
      this._label?.set_text(displayText);
    } else {
      this._label?.set_text('Nenhuma música tocando');
    }

    const playerName = metadata.playerName ?? '';
    let iconName = 'audio-x-generic-symbolic';

    if (playerName.includes('spotify')) {
      iconName = 'spotify-client';
    } else if (playerName.includes('chrome') || playerName.includes('firefox')) {
      iconName = 'youtube';
    }

    this._icon?.set_icon_name(iconName);

    if (metadata.artUrl && this._albumArt) {
      try {
        const file = Gio.File.new_for_uri(metadata.artUrl);
        const texture = St.TextureCache.get_default().load_file_async(
          file,
          200,
          200,
          1,
          1
        );
        this._albumArt.set_child(texture);
      } catch (e) {
        console.error(`Failed to load album art: ${e}`);
        this._setDefaultAlbumArt();
      }
    } else {
      this._setDefaultAlbumArt();
    }

    if (this._playPauseButton) {
      const child = this._playPauseButton.get_child() as St.Icon;
      const iconName = status === 'Playing'
        ? 'media-playback-pause-symbolic'
        : 'media-playback-start-symbolic';
      child.set_icon_name(iconName);
    }
  }

  private _setDefaultAlbumArt(): void {
    if (!this._albumArt) return;

    const icon = new St.Icon({
      icon_name: 'audio-x-generic-symbolic',
      icon_size: 100,
      style: 'margin: 50px;',
    });
    this._albumArt.set_child(icon);
  }

  override disable() {
    console.log(`Disabling ${this.metadata.name}`);

    if (this._nameOwnerChangedSignal !== null) {
      Gio.DBus.session.signal_unsubscribe(this._nameOwnerChangedSignal);
      this._nameOwnerChangedSignal = null;
    }

    this._player?.destroy();
    this._player = null;

    this._indicator?.destroy();
    this._indicator = null;
    this._icon = null;
    this._label = null;
    this._albumArt = null;
    this._playPauseButton = null;
  }
}