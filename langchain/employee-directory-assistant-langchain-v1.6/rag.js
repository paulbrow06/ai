import fs from "fs";
import { Document } from "@langchain/core/documents";
import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";

export async function createEmployeeRetriever() {
  const list = JSON.parse(fs.readFileSync("./data/employees.json", "utf-8"));
  const docs = list.map(
    (e) =>
      new Document({
        pageContent: `${e.name} - ${e.role}, ${e.department} (${e.location})`,
      }),
  );

  const embeddings = new GoogleGenerativeAIEmbeddings({
    model: "gemini-embedding-001",
  });

  const store = await MemoryVectorStore.fromDocuments(docs, embeddings);
  return store.asRetriever(2);
}
