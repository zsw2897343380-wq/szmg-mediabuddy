/** Uploaded SVGs are isolated images, never injected into the page DOM. */
export default function StarterIcon({
  icon,
  icon_svg,
}: {
  icon?: string;
  icon_svg?: string;
}) {
  return icon_svg ? (
    <img
      src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(icon_svg)}`}
      alt=""
      aria-hidden="true"
      width={20}
      height={20}
      style={{
        display: "inline-block",
        verticalAlign: "middle",
        objectFit: "contain",
        flexShrink: 0,
      }}
    />
  ) : (
    <span aria-hidden="true">{icon}</span>
  );
}
