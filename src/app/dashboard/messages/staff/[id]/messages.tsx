import { formatWhen } from "@/lib/time";

/** What the program team and this account wrote to each other. */
export function StaffMessages({ messages }: { messages: { id: string; sender_name: string; sender_side: string; body: string; created_at: string }[] }) {
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      {messages.map((message) => (
        <div key={message.id} className={`flex ${message.sender_side === "family" ? "justify-end" : "justify-start"}`}>
          <div className={`max-w-[85%] rounded-2xl px-4 py-2 ${message.sender_side === "family" ? "bg-pine-700 text-white" : "bg-card text-ink ring-1 ring-line"}`}>
            <p className="text-xs font-semibold">{message.sender_name}</p>
            <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>
            <p className="mt-1 text-xs opacity-70">{formatWhen(message.created_at)}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
