import { useState } from "react";
import { FileCode2 } from "lucide-react";
import { useAuthImageSrc } from "../hooks/useAuthImageSrc";

export default function SharedSkillIcon({
  url,
  size = 48,
}: {
  url?: string;
  size?: number;
}) {
  const [failedUrl, setFailedUrl] = useState("");
  const { src, loadState } = useAuthImageSrc(url ?? "");
  if (!src || loadState !== "ready" || url === failedUrl)
    return <FileCode2 size={size / 2} aria-hidden />;
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(url ?? "")}
      style={{ objectFit: "cover" }}
    />
  );
}
