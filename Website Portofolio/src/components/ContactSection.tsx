import { FormEvent, useState } from "react";

type Status = "idle" | "submitting" | "success" | "error";

export function ContactSection() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [goal, setGoal] = useState("Technical role");
  const [message, setMessage] = useState("");
  const [botcheck, setBotcheck] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [feedback, setFeedback] = useState("");

  const accessKey = import.meta.env.VITE_WEB3FORMS_ACCESS_KEY;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (botcheck) return;

    if (!accessKey) {
      setStatus("error");
      setFeedback("Form endpoint belum dikonfigurasi.");
      return;
    }

    setStatus("submitting");
    setFeedback("");

    try {
      const res = await fetch("https://api.web3forms.com/submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          access_key: accessKey,
          subject: `Portfolio Inquiry (${goal}) from ${name}`,
          from_name: name,
          email,
          goal,
          message,
        }),
      });

      const data = await res.json();

      if (res.ok && data.success) {
        setStatus("success");
        setFeedback("Pesan terkirim langsung ke email. Terima kasih sudah menghubungi.");
        setName("");
        setEmail("");
        setGoal("Technical role");
        setMessage("");
      } else {
        setStatus("error");
        setFeedback(data.message || "Gagal mengirim pesan. Coba lagi beberapa saat.");
      }
    } catch {
      setStatus("error");
      setFeedback("Koneksi bermasalah. Silakan coba lagi atau hubungi via email langsung.");
    }
  }

  return (
    <section id="contact" className="bg-[#F6F4EF] text-[#161616] py-16 px-6">
      <div className="max-w-5xl mx-auto grid md:grid-cols-12 gap-6">
        <div className="md:col-span-4 rounded-[18px] border border-[#D6D3CD] bg-[#FAF8F5] p-8 flex flex-col justify-between">
          <div>
            <p className="text-xs tracking-[0.18em] uppercase text-[#70747A]">Get in touch</p>
            <h2 className="mt-3 font-serif text-4xl leading-tight">
              How can I help you?
            </h2>
            <p className="mt-4 text-sm text-[#444444] leading-relaxed">
              Share a little about your project or opportunity, and I will get back to you by email.
            </p>
          </div>
          <div className="mt-8 text-xs text-[#70747A] space-y-1">
            <p>afadkress@gmail.com</p>
            <p>0853-3010-3181</p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="md:col-span-8 rounded-[18px] border border-[#D6D3CD] bg-[#FAF8F5] p-8 space-y-5"
        >
          <input
            type="checkbox"
            name="botcheck"
            value={botcheck}
            onChange={(e) => setBotcheck(e.target.value)}
            className="hidden"
            tabIndex={-1}
            autoComplete="off"
          />

          <div>
            <label className="block text-xs font-medium mb-1.5">Your name *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Muchamad Fadlulloh"
              className="w-full rounded-[10px] border border-[#D6D3CD] bg-[#F6F4EF] px-4 py-2.5 text-sm"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5">Email *</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full rounded-[10px] border border-[#D6D3CD] bg-[#F6F4EF] px-4 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5">Choose your goal *</label>
              <select
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                className="w-full rounded-[10px] border border-[#D6D3CD] bg-[#F6F4EF] px-4 py-2.5 text-sm"
              >
                <option value="Technical role">Technical role</option>
                <option value="Internship / Kerja Praktik">Internship / Kerja Praktik</option>
                <option value="Game Jam / Collaboration">Game Jam / Collaboration</option>
                <option value="Freelance / Prototype">Freelance / Prototype</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5">Write a message *</label>
            <textarea
              required
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Tell me about the role, timeline, or game project..."
              className="w-full rounded-[10px] border border-[#D6D3CD] bg-[#F6F4EF] px-4 py-2.5 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-1">
            <button
              type="submit"
              disabled={status === "submitting"}
              className="rounded-full bg-[#1F5E43] px-7 py-2.5 text-sm font-medium text-white disabled:opacity-60"
            >
              {status === "submitting" ? "Sending..." : "Submit"}
            </button>
            <span className="text-xs text-[#70747A]">
              {feedback || "Sent directly to inbox without opening a Gmail draft."}
            </span>
          </div>
        </form>
      </div>
    </section>
  );
}
