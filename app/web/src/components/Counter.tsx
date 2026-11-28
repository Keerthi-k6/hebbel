import { useState } from "react";

export default function Counter() {
  const [count, setCount] = useState(0);
  return (
    <button
      type="button"
      className="rounded border border-hebbel-accent px-3 py-1 text-hebbel-accent"
      onClick={() => setCount(count + 1)}
    >
      Placeholder island: {count}
    </button>
  );
}
