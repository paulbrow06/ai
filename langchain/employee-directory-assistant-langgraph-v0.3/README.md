# Create .env

GROQ_API_KEY=
GOOGLE_API_KEY=

```bash
npm i
npm run start
```

## Instructions / How to use it:

"Who is in Engineering in Pune?" - structured filter + RAG lookup

"How many people are in Engineering?" - triggers headcount_by_dept tool

"Which of them is in Hyderabad?" - tests chat memory (because we didn't ask who)
Which of those did I ask about first? (Here's another one ask this question still we didn't give it a context yet it picks the name from the first questions)

"Change his department to Product" - updateEmployeeDeptTool function tool writes "Product" to data/employees.json, refreshes retriever, and confirms.

"How many people are in Product now?" reads the updated JSON and returns 2
