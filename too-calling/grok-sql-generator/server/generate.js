import "dotenv/config";
import Groq from "groq-sdk";
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// This was the old way (original generate file)
const generate = async (queryDescription) => {
  //   const daVinci = async (queryDescription) => {
  //     const response = await openaiClient.createCompletion({
  //       model: "text-davinci-003",
  //       prompt: `Convert the following natural language description into a SQL query:\n\n${queryDescription}`,
  //       max_tokens: 100,
  //       temperature: 0,
  //     });
  //     return response.data.choices[0].text;
  //   };

  // const chatGPT = async (queryDescription) => {
  //   const message = [
  //     { role: "system", content: `You are a translator from plain English to SQL.` },
  //     { role: "user", content: `Convert the following natural language description into a SQL query:\n\nShow all all the elements in the table users` },
  //     { role: "assistant", content: "SELECT * FROM users;" },
  //     { role: "user", content: `Convert the following natural language description into a SQL query:\n\n${queryDescription}` },
  //   ];
  //   const response = await openaiClient.createChatCompletion({
  //     model: "gpt-3.5-turbo",
  //     messages: message,
  //   });

  //   return response.data.choices[0].message.content;
  // }

  const GROK = async (queryDescription) => {
    // queryDescription = "show the elements of the table users";
    const getGroqChatCompletion = await groq.chat.completions.create({
      messages: [
        {
          role: "system",
          content: `You are a translator from plain English to SQL.`,
        },
        {
          role: "user",
          content: `Convert the following natural language description into a SQL query:\n\nShow all the elements in the table users`,
        },
        { role: "assistant", content: "SELECT * FROM users;" },
        {
          role: "user",
          content: `Convert the following natural language description into a SQL query:\n\n${queryDescription}`,
        },
      ],
      model: "llama-3.3-70b-versatile",
    });
    const chatCompletion = getGroqChatCompletion;
    console.error(chatCompletion);
    console.error("-----------------------------------------------");
    console.error(chatCompletion.choices[0]?.message?.content || "");
    return chatCompletion.choices[0]?.message?.content || "";
  };

  const sqlQuery = await GROK(queryDescription);
  return sqlQuery;
};

export default generate;
