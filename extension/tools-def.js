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
      name: 'find',
      readOnly: true,
      description: 'Sucht Elemente nach Beschreibung, z. B. "Suchfeld", "Warenkorb-Button" oder "Link zu Impressum". Liefert bis zu 20 Treffer mit Referenzen wie read_page. Schneller als read_page auf großen Seiten.',
      input_schema: { type: 'object', properties: { tab_id: TAB, query: { type: 'string' } }, required: ['query'] }
    },
    {
      name: 'screenshot',
      readOnly: true,
      description: 'Macht ein Bildschirmfoto des sichtbaren Bereichs. Die Bildpixel entsprechen den Koordinaten für click (x, y).',
      input_schema: { type: 'object', properties: { tab_id: TAB } }
    },
    {
      name: 'zoom',
      readOnly: true,
      description: 'Vergrößert einen Ausschnitt des sichtbaren Bereichs, um kleine Schrift oder Bedienelemente genau anzusehen. region = [x0, y0, x1, y1] in den Koordinaten des letzten Bildschirmfotos.',
      input_schema: {
        type: 'object',
        properties: {
          tab_id: TAB,
          region: { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 }
        },
        required: ['region']
      }
    },
    {
      name: 'click',
      description: 'Klickt auf ein Element, entweder per Referenz aus read_page/find (bevorzugt) oder per Koordinaten aus screenshot. Mit button und clicks auch Rechtsklick, Mittelklick, Doppel- und Dreifachklick.',
      input_schema: {
        type: 'object',
        properties: {
          tab_id: TAB,
          ref: { type: 'string', description: 'Referenz wie ref_12' },
          x: { type: 'number', description: 'x-Koordinate im Viewport' },
          y: { type: 'number', description: 'y-Koordinate im Viewport' },
          button: { type: 'string', enum: ['left', 'right', 'middle'], description: 'Maustaste. Standard: left.' },
          clicks: { type: 'integer', enum: [1, 2, 3], description: '1 = einfach, 2 = Doppelklick, 3 = Dreifachklick (markiert Absatz). Standard: 1.' },
          modifiers: { type: 'string', description: 'Gehaltene Tasten, z. B. "shift", "cmd", "alt+shift".' }
        }
      }
    },
    {
      name: 'hover',
      description: 'Bewegt die Maus über ein Element (ref) oder an eine Stelle (x, y), ohne zu klicken. Öffnet z. B. Menüs, die beim Überfahren aufklappen.',
      input_schema: {
        type: 'object',
        properties: {
          tab_id: TAB,
          ref: { type: 'string' },
          x: { type: 'number' },
          y: { type: 'number' }
        }
      }
    },
    {
      name: 'drag',
      description: 'Zieht mit gedrückter Maustaste von einem Element oder Punkt zu einem anderen (Schieberegler, Sortieren, Drag-and-drop). Start: from_ref oder from_x/from_y. Ziel: to_ref oder to_x/to_y.',
      input_schema: {
        type: 'object',
        properties: {
          tab_id: TAB,
          from_ref: { type: 'string' },
          from_x: { type: 'number' },
          from_y: { type: 'number' },
          to_ref: { type: 'string' },
          to_x: { type: 'number' },
          to_y: { type: 'number' }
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
      name: 'form_input',
      description: 'Setzt den Wert eines Formularelements direkt: Auswahlliste (Text oder Wert der Option), Kästchen und Optionsfelder (true/false), Schieberegler, Datum, Zahl oder Textfeld. Passwort- und Kartenfelder werden nicht ausgefüllt.',
      input_schema: {
        type: 'object',
        properties: {
          tab_id: TAB,
          ref: { type: 'string', description: 'Referenz des Formularelements' },
          value: { description: 'Neuer Wert. Für Kästchen true oder false.' }
        },
        required: ['ref', 'value']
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
      name: 'javascript_tool',
      bridgeOnly: true,
      description: 'Führt JavaScript im Seitenkontext des Tabs aus (wie in der Entwicklerkonsole, mit Zugriff auf window und die Variablen der Seite). '
        + 'Der Wert des letzten Ausdrucks wird zurückgegeben; await ist erlaubt. Höchstens 110 s pro Aufruf. '
        + 'Nur für die Brücke und nur, wenn in den Lotse-Einstellungen „JavaScript erlauben“ eingeschaltet ist.',
      input_schema: { type: 'object', properties: { tab_id: TAB, text: { type: 'string', description: 'Der JavaScript-Code.' } }, required: ['text'] }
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
