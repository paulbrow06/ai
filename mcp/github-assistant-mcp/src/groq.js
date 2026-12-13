import Groq from "groq-sdk";

export async function summarizeWithGroq(prompt) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey || apiKey.startsWith("gsk_paste")) {
    throw new Error(
      "GROQ_API_KEY is missing. Create one at https://console.groq.com/keys and put it in .env",
    );
  }

  const groq = new Groq({ apiKey });
  const completion = await groq.chat.completions.create({
    model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
    temperature: 0.2,
    messages: [
      {
        role: "system",
        content:
          "You summarize GitHub pull requests in plain English. Use short bullets. Do not invent files that are not in the prompt.",
      },
      { role: "user", content: prompt },
    ],
  });

  return completion.choices[0]?.message?.content || "(empty summary)";
}
