// Every piece of interface text. {n} is filled in by t(), {n:stop|stops} picks
// the singular or the plural.
export const STRINGS = {

  tab_trip: 'Trip', tab_look: 'Look', tab_video: 'Video',

  title_ph: 'Name your trip', subtitle_ph: 'Dates, crew, a one-liner',
  search_ph: 'Add a place: city, sight, address',
  search_enter: 'Press Enter to search', search_none: 'No places found',
  search_fail: 'Search is unreachable right now',
  stops: 'Stops', stop_hint: 'Click the map to add a stop. Drag pins or numbers to rearrange.',
  empty_t: 'No stops yet', empty_b: 'Search above, click the map, or start from photos.',
  return_start: 'Return to start', clear_all: 'Clear all',
  start_with: 'Start from',
  from_photos: 'Photos', from_photos_s: 'Reads GPS, stays on your device',
  from_text: 'A sentence', from_text_s: '“Lisbon to Madrid by train”',
  from_file: 'A file', from_file_s: 'GPX, KML, GeoJSON',
  text_ph: 'Lisbon to Madrid by train, then Barcelona by car',
  build: 'Build trip', export_file: 'Save trip file',

  drag: 'Drag to reorder', rename: 'Click to rename', more: 'More',
  add_photo: 'Add photos', photos: 'Photos', note: 'Note', date: 'Date',
  note_ph: 'A line to show at this stop', date_ph: 'e.g. 12 May',
  move_up: 'Move up', move_down: 'Move down', duplicate: 'Duplicate', remove: 'Remove',
  remove_photo: 'Remove photo', transport_to: 'Transport to {name}',

  map_style: 'Map', camera: 'Camera', cam_follow: 'Follow', cam_tilt: 'Tilt', cam_chase: 'Chase', cam_overview: 'Overview',
  globe: 'Globe', terrain: '3D terrain', real_routes: 'Real roads and sea lanes', map_labels: 'Map labels',
  on_screen: 'On screen', labels: 'Stop names', counter: 'Distance counter', countries: 'Light up countries',
  stats: 'Closing summary', glow: 'Route glow',
  lettering: 'Lettering', face_modern: 'Modern', face_editorial: 'Editorial', face_expedition: 'Expedition',
  accent: 'Accent', custom_color: 'Custom color', hue: 'Hue', shade: 'Shade', hex: 'Hex code', pace: 'Pace', pace_slow: 'Cinematic', pace_fast: 'Snappy',
  units: 'Units', km: 'km', mi: 'mi',

  output: 'Output', frame: 'Frame', resolution: 'Resolution', fps: 'Frame rate', format: 'Format',
  soundtrack: 'Soundtrack', volume: 'Volume', music_none: 'Silent', music_file: 'Your own file', music_pick: 'Choose a file',
  music_drift: 'Drift', music_drift_s: 'slow, airy', music_golden: 'Golden hour', music_golden_s: 'warm, upbeat',
  music_night: 'Night train', music_night_s: 'mellow beat', music_summit: 'Summit', music_summit_s: 'driving, epic',
  music_note: 'Built-in tracks are generated on your device and free to use anywhere.',
  listen: 'Listen', stop_listen: 'Stop',
  handle: 'Corner text', optional: 'optional',
  est: '{dur} · {w}×{h} · about {mb} MB',

  export_video: 'Export video', share: 'Share', undo: 'Undo', redo: 'Redo', toggle_panel: 'Toggle panel',
  help: 'Shortcuts', play: 'Play', pause: 'Pause', back_to_edit: 'Back to editing',
  on_the_way: '{mode} to {name}', opening: 'Opening', closing: 'Closing',
  timeline: 'Timeline', my_trips: 'My trips', new_trip: 'New trip', samples: 'Samples', untitled: 'Untitled trip',
  n_stops: '{n} {n:stop|stops}', delete_trip: 'Delete trip',

  saved: 'Saved on this device', saving: 'Saving…', save_off: 'Not saved: storage is blocked',
  prep_routes: 'Finding routes {a}/{b}', prep_map: 'Loading the map', prep_music: 'Preparing the soundtrack',
  rendering: 'Rendering {p}%', left: '{t} left', finishing: 'Finishing up', cancel: 'Cancel',
  recording_live: 'Recording in real time. Keep this tab in front.',
  ready: 'Your video is ready', download: 'Download', send_to: 'Share…', close: 'Close',
  export_fail: 'The export stopped: {e}', export_cancel: 'Export cancelled',

  style_failed: 'That map could not be reached, so satellite is back',
  need_two: 'Add at least two stops first',
  link_copied: 'Link copied. Photos stay on this device.',
  link_dialog: 'Copy this link', link_note: 'The whole trip is inside the link itself. Photos and music are not included.', copy: 'Copy',
  opened_shared: 'Opened a shared trip. Yours are still in the trips menu.', bad_link: 'That link could not be read',
  opened_file: 'Opened {name}: {n} {n:stop|stops}', bad_file: 'That file could not be read', no_points: 'No places in that file',
  file_saved: 'Trip file saved. Import it any time to continue.',
  cleared: 'Removed {n} {n:stop|stops}', removed: 'Removed {name}', trip_deleted: 'Trip deleted',
  photos_reading: 'Reading photos {a}/{b}', photos_built: 'Built {n} {n:stop|stops} from {p} {p:photo|photos}',
  photos_skipped: '{n} without location skipped', photos_nogps: 'None of those photos carry a location',
  photo_bad: 'That image could not be opened', photo_max: 'Up to {n} photos per stop', clear_search: 'Clear',
  geocoding: 'Looking up {name}', not_found: 'Couldn’t find “{name}”', need_two_places: 'Name at least two places',
  built_text: 'Built {n} {n:stop|stops}', music_bad: 'That audio file could not be decoded', drop_here: 'Drop photos, a trip file or music',

  s_stops: 'stops', s_countries: 'countries', s_country: 'country',
  m_plane: 'Plane', m_car: 'Car', m_train: 'Train', m_bus: 'Bus', m_boat: 'Ferry', m_bike: 'Bike', m_walk: 'Walk',
  m_camper: 'Camper', m_motorcycle: 'Motorcycle', m_tuktuk: 'Tuk-tuk',

  k_space: 'Play or pause', k_arrows: 'Step 1 s (Shift: 5 s)', k_jump: 'Previous / next stop', k_esc: 'Back to editing',
  k_undo: 'Undo / redo', k_export: 'Export video', k_panel: 'Toggle panel',
};

export function t(key, vars) {
  const s = STRINGS[key] ?? key;
  return vars ? s.replace(/\{(\w+)(?::([^|}]*)\|([^}]*))?\}/g, (_, k, one, many) => (many === undefined ? vars[k] ?? '' : vars[k] === 1 ? one : many)) : s;
}

// data-t sets text; data-t-ph sets the placeholder, data-t-title the tooltip and name
export function fillText() {
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-t-ph]')) el.placeholder = t(el.dataset.tPh);
  for (const el of document.querySelectorAll('[data-t-name]')) el.setAttribute('aria-label', t(el.dataset.tName));
  for (const el of document.querySelectorAll('[data-t-title]')) { el.dataset.tip = t(el.dataset.tTitle); el.setAttribute('aria-label', el.dataset.tip); }
}
