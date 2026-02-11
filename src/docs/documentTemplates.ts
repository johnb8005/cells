export interface DocumentTemplate {
  id: string;
  name: string;
  description: string;
  icon: string;
  content: string;
}

const today = new Date().toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export const documentTemplates: DocumentTemplate[] = [
  {
    id: 'european-letter',
    name: 'Formal Letter',
    description: 'European-style formal letter',
    icon: '✉️',
    content: `**Your Name**
Your Street Address
Your City, Postcode
Your Country

${today}

**Recipient Name**
Company/Organization
Street Address
City, Postcode
Country

---

Dear Mr./Ms. [Name],

**Re: Subject of the Letter**

I am writing to you regarding [state the purpose of your letter].

[Main body of the letter - explain your points clearly and concisely. Use separate paragraphs for different points.]

[If applicable, mention any attachments or enclosures.]

I look forward to hearing from you at your earliest convenience.

Yours sincerely,


*[Your Signature]*
**Your Name**
Your Title/Position
`,
  },
  {
    id: 'meeting-notes',
    name: 'Meeting Notes',
    description: 'Structured meeting minutes',
    icon: '📋',
    content: `# Meeting Notes

**Date:** ${today}
**Time:**
**Location:**
**Attendees:**

---

## Agenda

1. Topic 1
2. Topic 2
3. Topic 3

---

## Discussion

### Topic 1



### Topic 2



### Topic 3



---

## Action Items

- [ ] Action item 1 - *Owner* - Due date
- [ ] Action item 2 - *Owner* - Due date
- [ ] Action item 3 - *Owner* - Due date

---

## Next Meeting

**Date:**
**Time:**
**Location:**
`,
  },
  {
    id: 'project-proposal',
    name: 'Project Proposal',
    description: 'Professional project proposal',
    icon: '📊',
    content: `# Project Proposal

## Executive Summary

[Brief overview of the project - what it is, why it matters, and expected outcomes]

---

## Project Overview

### Background

[Context and background information]

### Objectives

- Objective 1
- Objective 2
- Objective 3

### Scope

[What is included and excluded from this project]

---

## Approach

### Methodology

[How the project will be executed]

### Timeline

| Phase | Description | Duration |
|-------|-------------|----------|
| Phase 1 | Planning | 2 weeks |
| Phase 2 | Development | 4 weeks |
| Phase 3 | Testing | 2 weeks |
| Phase 4 | Deployment | 1 week |

---

## Resources Required

- Resource 1
- Resource 2
- Resource 3

---

## Risk Assessment

| Risk | Impact | Mitigation |
|------|--------|------------|
| Risk 1 | High | Mitigation strategy |
| Risk 2 | Medium | Mitigation strategy |

---

## Conclusion

[Summary and call to action]
`,
  },
  {
    id: 'resume',
    name: 'CV / Resume',
    description: 'Professional curriculum vitae',
    icon: '👤',
    content: `# Your Name

**Your Professional Title**

📧 email@example.com | 📱 +00 123 456 789 | 📍 City, Country
🔗 linkedin.com/in/yourprofile | 🌐 yourwebsite.com

---

## Professional Summary

[2-3 sentences describing your professional background, key skills, and career objectives]

---

## Work Experience

### Job Title | Company Name
*Month Year - Present* | City, Country

- Achievement or responsibility 1
- Achievement or responsibility 2
- Achievement or responsibility 3

### Previous Job Title | Previous Company
*Month Year - Month Year* | City, Country

- Achievement or responsibility 1
- Achievement or responsibility 2
- Achievement or responsibility 3

---

## Education

### Degree Name | University Name
*Year - Year* | City, Country

- Relevant coursework or achievements
- GPA: X.XX (if applicable)

---

## Skills

**Technical:** Skill 1, Skill 2, Skill 3, Skill 4
**Languages:** Language 1 (Native), Language 2 (Fluent), Language 3 (Intermediate)
**Tools:** Tool 1, Tool 2, Tool 3

---

## Certifications

- Certification Name - Issuing Organization (Year)
- Certification Name - Issuing Organization (Year)

---

## References

*Available upon request*
`,
  },
  {
    id: 'blog-post',
    name: 'Blog Post',
    description: 'Article or blog post structure',
    icon: '📝',
    content: `# Your Compelling Title Here

*${today}* | *5 min read*

---

**Introduction paragraph that hooks the reader and explains what they'll learn from this article.**

---

## The Problem

[Describe the problem or challenge your readers face]

## Why It Matters

[Explain the importance and impact]

---

## The Solution

### Step 1: First Step

[Detailed explanation]

### Step 2: Second Step

[Detailed explanation]

### Step 3: Third Step

[Detailed explanation]

---

## Key Takeaways

- Takeaway 1
- Takeaway 2
- Takeaway 3

---

## Conclusion

[Wrap up your article with a summary and call to action]

---

*Did you find this helpful? Share your thoughts in the comments below!*
`,
  },
  {
    id: 'blank',
    name: 'Blank Document',
    description: 'Start from scratch',
    icon: '📄',
    content: `# Untitled Document

Start writing here...
`,
  },
];
