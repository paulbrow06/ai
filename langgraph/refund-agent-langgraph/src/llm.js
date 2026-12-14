import "dotenv/config";
import Groq from "groq-sdk";

if (!process.env.GROQ_API_KEY) {
  console.error("Missing GROQ_API_KEY.");
  process.exit(1);
}

const client = new Groq({ apiKey: process.env.GROQ_API_KEY });
const model = "openai/gpt-oss-120b";

export async function askText(system, user) {
  const response = await client.chat.completions.create({
    model,
    temperature: 0,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });
  return response.choices[0].message.content;
}

// Ask the model a question and get a JavaScript object back.
// Note: Groq's JSON mode needs the word "JSON" somewhere in the prompt.
export async function askJson(system, user) {
  const response = await client.chat.completions.create({
    model,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });
  return JSON.parse(response.choices[0].message.content);
}
