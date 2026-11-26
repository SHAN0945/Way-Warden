/** Web: OpenStreetMap embed (no API key, no tracking scripts). */
export function LiveMap({ latitude, longitude }: { latitude: number; longitude: number }) {
  const d = 0.006;
  const bbox = [longitude - d, latitude - d, longitude + d, latitude + d].map((n) => n.toFixed(5)).join(',');
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${latitude.toFixed(5)},${longitude.toFixed(5)}`;
  return (
    <iframe
      title="Map of last known location"
      src={src}
      style={{ width: '100%', height: 280, border: 0, borderRadius: 16 }}
      loading="lazy"
      referrerPolicy="no-referrer"
    />
  );
}
