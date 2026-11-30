# Third-party notices — ALNAV DMS

## Weather data
- **BMKG (Badan Meteorologi, Klimatologi, dan Geofisika)** — public weather forecast API (api.bmkg.go.id) and maritime
  forecasts. Attribution "BMKG" is shown on the Dashboard weather card as required by BMKG's open-data terms.
- **METAR observations** — issued by BMKG meteorological stations at Indonesian airports, read through the public NOAA
  Aviation Weather Center data API (aviationweather.gov). Used only as the visibility fallback, and only from
  Indonesian stations (ICAO WA/WI/WR). The station list
  `src/app/data/metar-stations.json` (ICAO code, latitude, longitude) comes from the same API's stationinfo endpoint;
  NOAA data is a US government work in the public domain.

## Desa/kelurahan index (`src/app/data/bmkg-desa.json`)
- Derived from the npm package **geografis** 1.3.2 by drizki — https://github.com/drizki/geografis. Code licensed MIT
  (per `package.json`; the package ships no LICENSE file). The README asks that the data not be sold and lists its data
  sources: cahyadsn/wilayah (Kemendagri area codes, Permendagri 72/2019 and 146.1-4717/2020), Kebijakan Satu Peta
  (satupeta.go.id), Open Elevation, OpenStreetMap and nomor.net.
- The desa coordinates may derive from **OpenStreetMap**: © OpenStreetMap contributors, data available under the Open
  Database License (ODbL) 1.0 — https://www.openstreetmap.org/copyright.
- Only the area code, latitude and longitude are kept. The index is used server-side to choose a BMKG area code; it is
  not sold and not distributed to browsers. Details: `docs/ALNAV-DMS-WEATHER.md` → *Data provenance*.
