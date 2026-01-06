// Type declarations for GJS runtime imports

declare module 'gi://St' {
  import St from '@girs/st-17';
  export default St;
}

declare module 'resource:///org/gnome/shell/ui/main.js' {
  export * from '@girs/gnome-shell/ui/main';
}

declare module 'resource:///org/gnome/shell/ui/panelMenu.js' {
  export * from '@girs/gnome-shell/ui/panelMenu';
}

declare module 'resource:///org/gnome/shell/ui/popupMenu.js' {
  export * from '@girs/gnome-shell/ui/popupMenu';
}

declare module 'resource:///org/gnome/shell/extensions/extension.js' {
  export * from '@girs/gnome-shell/extensions/extension';
}
