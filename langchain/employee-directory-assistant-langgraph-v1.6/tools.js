import { tool } from "@langchain/core/tools";
import { z } from "zod";
import fs from "fs";

const FILE_PATH = "./data/employees.json";

export const headcountByDeptTool = tool(
  async ({ department }) => {
    const list = JSON.parse(fs.readFileSync(FILE_PATH, "utf-8"));
    const count = list.filter(
      (e) => e.department.toLowerCase() === department.toLowerCase(),
    ).length;
    return `${department} has ${count} employee(s).`;
  },
  {
    name: "headcount_by_dept",
    description: "Count employees in a department.",
    schema: z.object({
      department: z.string(),
    }),
  },
);

export const updateEmployeeDeptTool = tool(
  async ({ name, department }) => {
    const list = JSON.parse(fs.readFileSync(FILE_PATH, "utf-8"));
    const emp = list.find((e) => e.name.toLowerCase() === name.toLowerCase());

    if (!emp) {
      return `Employee "${name}" not found.`;
    }

    emp.department = department;
    fs.writeFileSync(FILE_PATH, JSON.stringify(list, null, 2));
    return `Updated ${emp.name}'s department to ${department}.`;
  },
  {
    name: "update_employee_dept",
    description: "Update an employee's department in employees.json.",
    schema: z.object({
      name: z.string(),
      department: z.string(),
    }),
  },
);
