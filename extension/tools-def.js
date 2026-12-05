// Werkzeug-Definitionen für Lotse. Wird von der Erweiterung (background.js)
// und von der Claude-Code-Brücke (bridge/server.js) gemeinsam genutzt.
(function (root) {
  const TAB = { type: 'integer', description: 'Tab-ID (optional; Standard ist der aktuelle Tab).' };

  const TOOLS = [
    {
      name: 'get_page_text',
      readOnly: true,
      description: 'Liefert Titel, URL und den sichtbaren Text der Seite. Gut zum Lesen und Zusammenfassen.',
      input_schema: { type: 'object', properties: { tab_id: TAB } }
    },
    {
      name: 'read_page',
      readOnly: true,
      description: 'Liefert eine Liste der Seitenelemente (Links, Buttons, Eingabefelder, Überschriften, Text) mit Referenzen wie ref_12. Diese Referenzen nutzt du für click, type und scroll. Nach einem Seitenwechsel erneut aufrufen.',
      input_schema: {
        type: 'object',
        properties: {
          tab_id: TAB,
          interactive_only: { type: 'boolean', description: 'Nur bedienbare Elemente (kürzer). Standard: false.' }
        }
      }
    },
    {
      name: 'screenshot',
      readOnly: true,
      description: 'Macht ein Bildschirmfoto des sichtbaren Bereichs. Die Bildpixel entsprechen den Koordinaten für click (x, y).',
      input_schema: { type: 'object', properties: { tab_id: TAB } }
    },
    {
      name: 'click',
      description: 'Klickt auf ein Element, entweder per Referenz aus read_page (bevorzugt) oder per Koordinaten aus screenshot.',
      input_schema: {
        type: 'object',
        properties: {
          tab_id: TAB,
          ref: { type: 'string', description: 'Referenz wie ref_12' },
          x: { type: 'number', description: 'x-Koordinate im Viewport' },
          y: { type: 'number', description: 'y-Koordinate im Viewport' }
        }
      }
    },
    {
      name: 'type',
      description: 'Schreibt Text in ein Eingabefeld, Textfeld oder einen Editor. Bei Auswahllisten (select) wählt es die Option mit diesem Text. Passwort- und Kartenfelder werden nicht ausgefüllt.',
      input_schema: {
        type: 'object',
        properties: {
          tab_id: TAB,
          ref: { type: 'string', description: 'Referenz des Feldes, z. B. ref_7' },
          text: { type: 'string' },
          clear: { type: 'boolean', description: 'Vorhandenen Inhalt vorher löschen. Standard: true.' },
          submit: { type: 'boolean', description: 'Danach Enter drücken bzw. Formular absenden. Standard: false.' }
        },
        required: ['ref', 'text']
      }
    },
    {
      name: 'press_key',
      description: 'Drückt eine Taste im fokussierten Element, z. B. Enter, Tab, Escape, ArrowDown, Backspace.',
      input_schema: { type: 'object', properties: { tab_id: TAB, key: { type: 'string' } }, required: ['key'] }
    },
    {
      name: 'scroll',
      readOnly: true,
      description: 'Scrollt die Seite oder bringt ein Element (ref) in den sichtbaren Bereich.',
      input_schema: {
        type: 'object',
        properties: {
          tab_id: TAB,
          direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] },
          amount: { type: 'number', description: 'Pixel; Standard: etwa eine Bildschirmhöhe' },
          ref: { type: 'string', description: 'Element, das sichtbar gemacht werden soll' }
        }
      }
    },
    {
      name: 'navigate',
      description: 'Öffnet eine URL im Tab. Statt einer URL gehen auch "back", "forward" und "reload".',
      input_schema: { type: 'object', properties: { tab_id: TAB, url: { type: 'string' } }, required: ['url'] }
    },
    {
      name: 'wait',
      readOnly: true,
      description: 'Wartet einige Sekunden (höchstens 10), z. B. bis eine Seite nachgeladen hat.',
      input_schema: { type: 'object', properties: { seconds: { type: 'number' } }, required: ['seconds'] }
    },
    {
      name: 'tabs_list',
      readOnly: true,
      description: 'Listet alle offenen Tabs mit ID, Titel und URL.',
      input_schema: { type: 'object', properties: {} }
    },
    {
      name: 'tab_create',
      description: 'Öffnet einen neuen Tab (optional mit URL) und arbeitet ab dann in diesem Tab.',
      input_schema: { type: 'object', properties: { url: { type: 'string' } } }
    },
    {
      name: 'tab_select',
      description: 'Wechselt zu einem Tab und arbeitet ab dann in diesem Tab.',
      input_schema: { type: 'object', properties: { tab_id: { type: 'integer' } }, required: ['tab_id'] }
    },
    {
      name: 'tab_close',
      description: 'Schließt einen Tab.',
      input_schema: { type: 'object', properties: { tab_id: { type: 'integer' } }, required: ['tab_id'] }
    },
    {
      name: 'request_confirmation',
      panelOnly: true,
      description: 'Fragt den Nutzer um Erlaubnis. PFLICHT vor jeder Aktion, die etwas absendet, kauft, bezahlt, löscht, veröffentlicht, Nachrichten verschickt oder Einstellungen ändert. Beschreibe genau, was passieren wird.',
      input_schema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] }
    }
  ];

  root.LOTSE_TOOLS = TOOLS;
  if (typeof module !== 'undefined' && module.exports) module.exports = TOOLS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
