// Urenregister → Google Drive
// Ontvangt de gegevens van de urenregister-app en bewaart ze in je eigen Drive,
// in de map "Urenregister", bestand "urenregister-data.json".
var MAP = 'Urenregister';
var BESTAND = 'urenregister-data.json';

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    if (!data || !Array.isArray(data.entries)) return antwoord({ ok: false, fout: 'geen geldige gegevens' });
    var map = haalMap();
    var tekst = JSON.stringify(data, null, 1);
    var bestanden = map.getFilesByName(BESTAND);
    if (bestanden.hasNext()) bestanden.next().setContent(tekst);
    else map.createFile(BESTAND, tekst, 'application/json');
    return antwoord({ ok: true, bonnen: data.entries.length });
  } catch (err) {
    return antwoord({ ok: false, fout: String(err) });
  }
}

function doGet() {
  return antwoord({ ok: true, test: true });
}

function haalMap() {
  var it = DriveApp.getFoldersByName(MAP);
  return it.hasNext() ? it.next() : DriveApp.createFolder(MAP);
}

function antwoord(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
