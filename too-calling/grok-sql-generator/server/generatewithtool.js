import "dotenv/config";
import Groq from "groq-sdk";
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

const SCHEMA = `users(id, name, email, created_at)
orders(id, user_id, total, created_at)`;

const tools = [
  {
    type: "function",
    function: {
      name: "get_schema",
      description: "Get the database tables and columns",
      parameters: { type: "object", properties: {} },
    },
  },
];

const generate = async (queryDescription) => {
  const messages = [
    {
      role: "system",
      content: `You are a translator from plain English to SQL. Call get_schema first to see the tables. Reply with only the SQL query.`,
    },
    {
      role: "user",
      content: `Convert the following natural language description into a SQL query:\n\n${queryDescription}`,
    },
  ];

  // First call: model may ask for the schema
  let response = await groq.chat.completions.create({
    messages,
    model: "openai/gpt-oss-120b",
    tools,
  });
  let message = response.choices[0].message;

  // Run the tool and send results back
  if (message.tool_calls) {
    messages.push(message);
    for (const call of message.tool_calls) {
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: call.function.name === "get_schema" ? SCHEMA : "unknown tool",
      });
    }
    response = await groq.chat.completions.create({
      messages,
      model: "openai/gpt-oss-120b",
      tools,
    });
    message = response.choices[0].message;
  }

  return message.content || "";
};

export default generate;
