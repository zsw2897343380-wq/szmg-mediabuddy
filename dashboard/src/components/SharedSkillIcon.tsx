import { useState } from "react";
import { FileCode2 } from "lucide-react";

export default function SharedSkillIcon({
  url,
  size = 48,
}: {
  url?: string;
  size?: number;
}) {
  const [failedUrl, setFailedUrl] = useState("");
  if (!url || url === failedUrl)
    return <FileCode2 size={size / 2} aria-hidden />;
  return (
    <img
      src={url}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(url)}
      style={{ objectFit: "cover" }}
    />
  );
}
