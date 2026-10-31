// Spreadsheet function definitions for autocomplete and parameter hints

export interface FunctionParam {
  name: string;
  description: string;
  optional?: boolean;
}

export interface FunctionDef {
  name: string;
  category: string;
  description: string;
  syntax: string;
  params: FunctionParam[];
  example?: string;
}

export const FUNCTIONS: FunctionDef[] = [
  // Math & Statistics
  {
    name: "SUM",
    category: "Math",
    description: "Adds all numbers in a range",
    syntax: "SUM(number1, [number2], ...)",
    params: [
      { name: "number1", description: "First number or range to add" },
      {
        name: "number2",
        description: "Additional numbers or ranges",
        optional: true,
      },
    ],
    example: "=SUM(A1:A10)",
  },
  {
    name: "AVERAGE",
    category: "Statistics",
    description: "Returns the average of numbers",
    syntax: "AVERAGE(number1, [number2], ...)",
    params: [
      { name: "number1", description: "First number or range" },
      {
        name: "number2",
        description: "Additional numbers or ranges",
        optional: true,
      },
    ],
    example: "=AVERAGE(A1:A10)",
  },
  {
    name: "COUNT",
    category: "Statistics",
    description: "Counts cells containing numbers",
    syntax: "COUNT(value1, [value2], ...)",
    params: [
      { name: "value1", description: "First range to count" },
      { name: "value2", description: "Additional ranges", optional: true },
    ],
    example: "=COUNT(A1:A10)",
  },
  {
    name: "COUNTA",
    category: "Statistics",
    description: "Counts non-empty cells",
    syntax: "COUNTA(value1, [value2], ...)",
    params: [
      { name: "value1", description: "First range to count" },
      { name: "value2", description: "Additional ranges", optional: true },
    ],
    example: "=COUNTA(A1:A10)",
  },
  {
    name: "MAX",
    category: "Statistics",
    description: "Returns the largest value",
    syntax: "MAX(number1, [number2], ...)",
    params: [
      { name: "number1", description: "First number or range" },
      {
        name: "number2",
        description: "Additional numbers or ranges",
        optional: true,
      },
    ],
    example: "=MAX(A1:A10)",
  },
  {
    name: "MIN",
    category: "Statistics",
    description: "Returns the smallest value",
    syntax: "MIN(number1, [number2], ...)",
    params: [
      { name: "number1", description: "First number or range" },
      {
        name: "number2",
        description: "Additional numbers or ranges",
        optional: true,
      },
    ],
    example: "=MIN(A1:A10)",
  },
  {
    name: "MEDIAN",
    category: "Statistics",
    description: "Returns the median of numbers",
    syntax: "MEDIAN(number1, [number2], ...)",
    params: [
      { name: "number1", description: "First number or range" },
      {
        name: "number2",
        description: "Additional numbers or ranges",
        optional: true,
      },
    ],
    example: "=MEDIAN(A1:A10)",
  },
  {
    name: "STDEV",
    category: "Statistics",
    description:
      "Estimates standard deviation based on a sample (same as STDEV.S)",
    syntax: "STDEV(number1, [number2], ...)",
    params: [
      { name: "number1", description: "First number or range" },
      {
        name: "number2",
        description: "Additional numbers or ranges",
        optional: true,
      },
    ],
    example: "=STDEV(A1:A10)",
  },
  {
    name: "STDEV.S",
    category: "Statistics",
    description: "Estimates standard deviation based on a sample",
    syntax: "STDEV.S(number1, [number2], ...)",
    params: [
      { name: "number1", description: "First number or range" },
      {
        name: "number2",
        description: "Additional numbers or ranges",
        optional: true,
      },
    ],
    example: "=STDEV.S(A1:A10)",
  },
  {
    name: "STDEV.P",
    category: "Statistics",
    description: "Calculates standard deviation based on the entire population",
    syntax: "STDEV.P(number1, [number2], ...)",
    params: [
      { name: "number1", description: "First number or range" },
      {
        name: "number2",
        description: "Additional numbers or ranges",
        optional: true,
      },
    ],
    example: "=STDEV.P(A1:A10)",
  },
  {
    name: "STDEVP",
    category: "Statistics",
    description:
      "Calculates standard deviation based on the entire population (same as STDEV.P)",
    syntax: "STDEVP(number1, [number2], ...)",
    params: [
      { name: "number1", description: "First number or range" },
      {
        name: "number2",
        description: "Additional numbers or ranges",
        optional: true,
      },
    ],
    example: "=STDEVP(A1:A10)",
  },
  {
    name: "VAR",
    category: "Statistics",
    description: "Estimates variance based on a sample",
    syntax: "VAR(number1, [number2], ...)",
    params: [
      { name: "number1", description: "First number or range" },
      {
        name: "number2",
        description: "Additional numbers or ranges",
        optional: true,
      },
    ],
    example: "=VAR(A1:A10)",
  },
  {
    name: "ABS",
    category: "Math",
    description: "Returns the absolute value",
    syntax: "ABS(number)",
    params: [
      { name: "number", description: "Number to get absolute value of" },
    ],
    example: "=ABS(-5)",
  },
  {
    name: "ROUND",
    category: "Math",
    description: "Rounds to a specified number of digits",
    syntax: "ROUND(number, num_digits)",
    params: [
      { name: "number", description: "Number to round" },
      { name: "num_digits", description: "Number of decimal places" },
    ],
    example: "=ROUND(3.14159, 2)",
  },
  {
    name: "ROUNDUP",
    category: "Math",
    description: "Rounds up, away from zero",
    syntax: "ROUNDUP(number, num_digits)",
    params: [
      { name: "number", description: "Number to round" },
      { name: "num_digits", description: "Number of decimal places" },
    ],
    example: "=ROUNDUP(3.14, 1)",
  },
  {
    name: "ROUNDDOWN",
    category: "Math",
    description: "Rounds down, toward zero",
    syntax: "ROUNDDOWN(number, num_digits)",
    params: [
      { name: "number", description: "Number to round" },
      { name: "num_digits", description: "Number of decimal places" },
    ],
    example: "=ROUNDDOWN(3.99, 0)",
  },
  {
    name: "CEILING",
    category: "Math",
    description: "Rounds up to nearest multiple",
    syntax: "CEILING(number, significance)",
    params: [
      { name: "number", description: "Number to round" },
      { name: "significance", description: "Multiple to round to" },
    ],
    example: "=CEILING(4.2, 1)",
  },
  {
    name: "FLOOR",
    category: "Math",
    description: "Rounds down to nearest multiple",
    syntax: "FLOOR(number, significance)",
    params: [
      { name: "number", description: "Number to round" },
      { name: "significance", description: "Multiple to round to" },
    ],
    example: "=FLOOR(4.8, 1)",
  },
  {
    name: "SQRT",
    category: "Math",
    description: "Returns the square root",
    syntax: "SQRT(number)",
    params: [{ name: "number", description: "Number to find square root of" }],
    example: "=SQRT(16)",
  },
  {
    name: "POWER",
    category: "Math",
    description: "Returns number raised to a power",
    syntax: "POWER(number, power)",
    params: [
      { name: "number", description: "Base number" },
      { name: "power", description: "Exponent" },
    ],
    example: "=POWER(2, 3)",
  },
  {
    name: "MOD",
    category: "Math",
    description: "Returns the remainder after division",
    syntax: "MOD(number, divisor)",
    params: [
      { name: "number", description: "Number to divide" },
      { name: "divisor", description: "Divisor" },
    ],
    example: "=MOD(10, 3)",
  },
  {
    name: "INT",
    category: "Math",
    description: "Rounds down to the nearest integer",
    syntax: "INT(number)",
    params: [{ name: "number", description: "Number to round" }],
    example: "=INT(8.9)",
  },
  {
    name: "RAND",
    category: "Math",
    description: "Returns a random number between 0 and 1",
    syntax: "RAND()",
    params: [],
    example: "=RAND()",
  },
  {
    name: "RANDBETWEEN",
    category: "Math",
    description: "Returns a random integer between two values",
    syntax: "RANDBETWEEN(bottom, top)",
    params: [
      { name: "bottom", description: "Minimum value" },
      { name: "top", description: "Maximum value" },
    ],
    example: "=RANDBETWEEN(1, 100)",
  },
  {
    name: "PI",
    category: "Math",
    description: "Returns the value of Pi",
    syntax: "PI()",
    params: [],
    example: "=PI()",
  },
  {
    name: "LN",
    category: "Math",
    description: "Returns the natural logarithm",
    syntax: "LN(number)",
    params: [{ name: "number", description: "Positive number" }],
    example: "=LN(10)",
  },
  {
    name: "LOG",
    category: "Math",
    description: "Returns the logarithm of a number",
    syntax: "LOG(number, [base])",
    params: [
      { name: "number", description: "Positive number" },
      { name: "base", description: "Base (default 10)", optional: true },
    ],
    example: "=LOG(100, 10)",
  },
  {
    name: "LOG10",
    category: "Math",
    description: "Returns the base-10 logarithm",
    syntax: "LOG10(number)",
    params: [{ name: "number", description: "Positive number" }],
    example: "=LOG10(100)",
  },
  {
    name: "EXP",
    category: "Math",
    description: "Returns e raised to a power",
    syntax: "EXP(number)",
    params: [{ name: "number", description: "Exponent" }],
    example: "=EXP(1)",
  },
  {
    name: "PRODUCT",
    category: "Math",
    description: "Multiplies all numbers together",
    syntax: "PRODUCT(number1, [number2], ...)",
    params: [
      { name: "number1", description: "First number or range" },
      {
        name: "number2",
        description: "Additional numbers or ranges",
        optional: true,
      },
    ],
    example: "=PRODUCT(A1:A5)",
  },
  {
    name: "SUMIF",
    category: "Math",
    description: "Sums cells that meet a criteria",
    syntax: "SUMIF(range, criteria, [sum_range])",
    params: [
      { name: "range", description: "Range to evaluate" },
      { name: "criteria", description: "Condition to meet" },
      {
        name: "sum_range",
        description: "Cells to sum (optional)",
        optional: true,
      },
    ],
    example: '=SUMIF(A1:A10, ">5")',
  },
  {
    name: "COUNTIF",
    category: "Statistics",
    description: "Counts cells that meet a criteria",
    syntax: "COUNTIF(range, criteria)",
    params: [
      { name: "range", description: "Range to count" },
      { name: "criteria", description: "Condition to meet" },
    ],
    example: '=COUNTIF(A1:A10, ">5")',
  },
  {
    name: "AVERAGEIF",
    category: "Statistics",
    description: "Averages cells that meet a criteria",
    syntax: "AVERAGEIF(range, criteria, [average_range])",
    params: [
      { name: "range", description: "Range to evaluate" },
      { name: "criteria", description: "Condition to meet" },
      {
        name: "average_range",
        description: "Cells to average (optional)",
        optional: true,
      },
    ],
    example: '=AVERAGEIF(A1:A10, ">5")',
  },

  // Text functions
  {
    name: "CONCATENATE",
    category: "Text",
    description: "Joins text strings together",
    syntax: "CONCATENATE(text1, [text2], ...)",
    params: [
      { name: "text1", description: "First text string" },
      { name: "text2", description: "Additional text strings", optional: true },
    ],
    example: '=CONCATENATE(A1, " ", B1)',
  },
  {
    name: "CONCAT",
    category: "Text",
    description: "Joins text strings together",
    syntax: "CONCAT(text1, [text2], ...)",
    params: [
      { name: "text1", description: "First text string" },
      { name: "text2", description: "Additional text strings", optional: true },
    ],
    example: "=CONCAT(A1, B1)",
  },
  {
    name: "LEFT",
    category: "Text",
    description: "Returns leftmost characters",
    syntax: "LEFT(text, [num_chars])",
    params: [
      { name: "text", description: "Text string" },
      {
        name: "num_chars",
        description: "Number of characters (default 1)",
        optional: true,
      },
    ],
    example: '=LEFT("Hello", 2)',
  },
  {
    name: "RIGHT",
    category: "Text",
    description: "Returns rightmost characters",
    syntax: "RIGHT(text, [num_chars])",
    params: [
      { name: "text", description: "Text string" },
      {
        name: "num_chars",
        description: "Number of characters (default 1)",
        optional: true,
      },
    ],
    example: '=RIGHT("Hello", 2)',
  },
  {
    name: "MID",
    category: "Text",
    description: "Returns characters from the middle",
    syntax: "MID(text, start_num, num_chars)",
    params: [
      { name: "text", description: "Text string" },
      { name: "start_num", description: "Start position" },
      { name: "num_chars", description: "Number of characters" },
    ],
    example: '=MID("Hello", 2, 3)',
  },
  {
    name: "LEN",
    category: "Text",
    description: "Returns the length of text",
    syntax: "LEN(text)",
    params: [{ name: "text", description: "Text string" }],
    example: '=LEN("Hello")',
  },
  {
    name: "UPPER",
    category: "Text",
    description: "Converts text to uppercase",
    syntax: "UPPER(text)",
    params: [{ name: "text", description: "Text to convert" }],
    example: '=UPPER("hello")',
  },
  {
    name: "LOWER",
    category: "Text",
    description: "Converts text to lowercase",
    syntax: "LOWER(text)",
    params: [{ name: "text", description: "Text to convert" }],
    example: '=LOWER("HELLO")',
  },
  {
    name: "PROPER",
    category: "Text",
    description: "Capitalizes first letter of each word",
    syntax: "PROPER(text)",
    params: [{ name: "text", description: "Text to convert" }],
    example: '=PROPER("hello world")',
  },
  {
    name: "TRIM",
    category: "Text",
    description: "Removes extra spaces",
    syntax: "TRIM(text)",
    params: [{ name: "text", description: "Text to trim" }],
    example: '=TRIM("  hello  ")',
  },
  {
    name: "SUBSTITUTE",
    category: "Text",
    description: "Replaces text in a string",
    syntax: "SUBSTITUTE(text, old_text, new_text, [instance_num])",
    params: [
      { name: "text", description: "Original text" },
      { name: "old_text", description: "Text to replace" },
      { name: "new_text", description: "Replacement text" },
      {
        name: "instance_num",
        description: "Which instance to replace",
        optional: true,
      },
    ],
    example: '=SUBSTITUTE("Hello", "l", "x")',
  },
  {
    name: "REPLACE",
    category: "Text",
    description: "Replaces characters by position",
    syntax: "REPLACE(old_text, start_num, num_chars, new_text)",
    params: [
      { name: "old_text", description: "Original text" },
      { name: "start_num", description: "Start position" },
      { name: "num_chars", description: "Characters to replace" },
      { name: "new_text", description: "Replacement text" },
    ],
    example: '=REPLACE("Hello", 2, 3, "xx")',
  },
  {
    name: "FIND",
    category: "Text",
    description: "Finds text (case-sensitive)",
    syntax: "FIND(find_text, within_text, [start_num])",
    params: [
      { name: "find_text", description: "Text to find" },
      { name: "within_text", description: "Text to search in" },
      { name: "start_num", description: "Starting position", optional: true },
    ],
    example: '=FIND("l", "Hello")',
  },
  {
    name: "SEARCH",
    category: "Text",
    description: "Finds text (case-insensitive)",
    syntax: "SEARCH(find_text, within_text, [start_num])",
    params: [
      { name: "find_text", description: "Text to find" },
      { name: "within_text", description: "Text to search in" },
      { name: "start_num", description: "Starting position", optional: true },
    ],
    example: '=SEARCH("L", "Hello")',
  },
  {
    name: "TEXT",
    category: "Text",
    description: "Formats a number as text",
    syntax: "TEXT(value, format_text)",
    params: [
      { name: "value", description: "Number to format" },
      { name: "format_text", description: "Format pattern" },
    ],
    example: '=TEXT(1234.5, "#,##0.00")',
  },
  {
    name: "VALUE",
    category: "Text",
    description: "Converts text to a number",
    syntax: "VALUE(text)",
    params: [{ name: "text", description: "Text to convert" }],
    example: '=VALUE("123")',
  },
  {
    name: "REPT",
    category: "Text",
    description: "Repeats text a given number of times",
    syntax: "REPT(text, number_times)",
    params: [
      { name: "text", description: "Text to repeat" },
      { name: "number_times", description: "Number of repetitions" },
    ],
    example: '=REPT("*", 5)',
  },

  // Logical functions
  {
    name: "IF",
    category: "Logical",
    description: "Returns one value if true, another if false",
    syntax: "IF(logical_test, value_if_true, [value_if_false])",
    params: [
      { name: "logical_test", description: "Condition to test" },
      { name: "value_if_true", description: "Value if condition is true" },
      {
        name: "value_if_false",
        description: "Value if condition is false",
        optional: true,
      },
    ],
    example: '=IF(A1>10, "High", "Low")',
  },
  {
    name: "IFS",
    category: "Logical",
    description: "Checks multiple conditions",
    syntax: "IFS(logical_test1, value1, [logical_test2, value2], ...)",
    params: [
      { name: "logical_test1", description: "First condition" },
      { name: "value1", description: "First value" },
      {
        name: "logical_test2",
        description: "Second condition",
        optional: true,
      },
      { name: "value2", description: "Second value", optional: true },
    ],
    example: '=IFS(A1>90, "A", A1>80, "B", TRUE, "C")',
  },
  {
    name: "AND",
    category: "Logical",
    description: "Returns TRUE if all arguments are TRUE",
    syntax: "AND(logical1, [logical2], ...)",
    params: [
      { name: "logical1", description: "First condition" },
      {
        name: "logical2",
        description: "Additional conditions",
        optional: true,
      },
    ],
    example: "=AND(A1>5, A1<10)",
  },
  {
    name: "OR",
    category: "Logical",
    description: "Returns TRUE if any argument is TRUE",
    syntax: "OR(logical1, [logical2], ...)",
    params: [
      { name: "logical1", description: "First condition" },
      {
        name: "logical2",
        description: "Additional conditions",
        optional: true,
      },
    ],
    example: "=OR(A1<5, A1>10)",
  },
  {
    name: "NOT",
    category: "Logical",
    description: "Reverses the logical value",
    syntax: "NOT(logical)",
    params: [{ name: "logical", description: "Value to reverse" }],
    example: "=NOT(A1>5)",
  },
  {
    name: "TRUE",
    category: "Logical",
    description: "Returns TRUE",
    syntax: "TRUE()",
    params: [],
    example: "=TRUE()",
  },
  {
    name: "FALSE",
    category: "Logical",
    description: "Returns FALSE",
    syntax: "FALSE()",
    params: [],
    example: "=FALSE()",
  },
  {
    name: "IFERROR",
    category: "Logical",
    description: "Returns a value if error, otherwise the result",
    syntax: "IFERROR(value, value_if_error)",
    params: [
      { name: "value", description: "Value to check for error" },
      { name: "value_if_error", description: "Value to return if error" },
    ],
    example: "=IFERROR(A1/B1, 0)",
  },
  {
    name: "IFNA",
    category: "Logical",
    description: "Returns a value if #N/A error",
    syntax: "IFNA(value, value_if_na)",
    params: [
      { name: "value", description: "Value to check" },
      { name: "value_if_na", description: "Value if #N/A" },
    ],
    example: '=IFNA(VLOOKUP(A1,B:C,2,0), "Not found")',
  },
  {
    name: "ISBLANK",
    category: "Logical",
    description: "Returns TRUE if cell is empty",
    syntax: "ISBLANK(value)",
    params: [{ name: "value", description: "Cell to check" }],
    example: "=ISBLANK(A1)",
  },
  {
    name: "ISERROR",
    category: "Logical",
    description: "Returns TRUE if value is an error",
    syntax: "ISERROR(value)",
    params: [{ name: "value", description: "Value to check" }],
    example: "=ISERROR(A1/0)",
  },
  {
    name: "ISNUMBER",
    category: "Logical",
    description: "Returns TRUE if value is a number",
    syntax: "ISNUMBER(value)",
    params: [{ name: "value", description: "Value to check" }],
    example: "=ISNUMBER(A1)",
  },
  {
    name: "ISTEXT",
    category: "Logical",
    description: "Returns TRUE if value is text",
    syntax: "ISTEXT(value)",
    params: [{ name: "value", description: "Value to check" }],
    example: "=ISTEXT(A1)",
  },

  // Lookup functions
  {
    name: "VLOOKUP",
    category: "Lookup",
    description:
      "Looks up value in first column and returns value from another column",
    syntax: "VLOOKUP(lookup_value, table_array, col_index_num, [range_lookup])",
    params: [
      { name: "lookup_value", description: "Value to search for" },
      { name: "table_array", description: "Range to search in" },
      { name: "col_index_num", description: "Column number to return" },
      {
        name: "range_lookup",
        description: "TRUE for approximate, FALSE for exact",
        optional: true,
      },
    ],
    example: "=VLOOKUP(A1, B:D, 2, FALSE)",
  },
  {
    name: "HLOOKUP",
    category: "Lookup",
    description:
      "Looks up value in first row and returns value from another row",
    syntax: "HLOOKUP(lookup_value, table_array, row_index_num, [range_lookup])",
    params: [
      { name: "lookup_value", description: "Value to search for" },
      { name: "table_array", description: "Range to search in" },
      { name: "row_index_num", description: "Row number to return" },
      {
        name: "range_lookup",
        description: "TRUE for approximate, FALSE for exact",
        optional: true,
      },
    ],
    example: "=HLOOKUP(A1, B1:Z3, 2, FALSE)",
  },
  {
    name: "INDEX",
    category: "Lookup",
    description: "Returns value at given row and column",
    syntax: "INDEX(array, row_num, [col_num])",
    params: [
      { name: "array", description: "Range to return from" },
      { name: "row_num", description: "Row number" },
      { name: "col_num", description: "Column number", optional: true },
    ],
    example: "=INDEX(A1:C10, 2, 3)",
  },
  {
    name: "MATCH",
    category: "Lookup",
    description: "Returns position of value in range",
    syntax: "MATCH(lookup_value, lookup_array, [match_type])",
    params: [
      { name: "lookup_value", description: "Value to find" },
      { name: "lookup_array", description: "Range to search" },
      {
        name: "match_type",
        description: "1=less than, 0=exact, -1=greater than",
        optional: true,
      },
    ],
    example: "=MATCH(A1, B:B, 0)",
  },
  {
    name: "XLOOKUP",
    category: "Lookup",
    description: "Modern lookup function",
    syntax:
      "XLOOKUP(lookup_value, lookup_array, return_array, [if_not_found], [match_mode])",
    params: [
      { name: "lookup_value", description: "Value to search for" },
      { name: "lookup_array", description: "Array to search in" },
      { name: "return_array", description: "Array to return from" },
      {
        name: "if_not_found",
        description: "Value if not found",
        optional: true,
      },
      {
        name: "match_mode",
        description: "0=exact, -1=exact or smaller, 1=exact or larger",
        optional: true,
      },
    ],
    example: '=XLOOKUP(A1, B:B, C:C, "Not found")',
  },
  {
    name: "CHOOSE",
    category: "Lookup",
    description: "Returns value from list based on index",
    syntax: "CHOOSE(index_num, value1, [value2], ...)",
    params: [
      { name: "index_num", description: "Position to return" },
      { name: "value1", description: "First value" },
      { name: "value2", description: "Additional values", optional: true },
    ],
    example: '=CHOOSE(2, "A", "B", "C")',
  },
  {
    name: "OFFSET",
    category: "Lookup",
    description: "Returns a range offset from a starting point",
    syntax: "OFFSET(reference, rows, cols, [height], [width])",
    params: [
      { name: "reference", description: "Starting cell" },
      { name: "rows", description: "Rows to offset" },
      { name: "cols", description: "Columns to offset" },
      { name: "height", description: "Height of result", optional: true },
      { name: "width", description: "Width of result", optional: true },
    ],
    example: "=OFFSET(A1, 2, 3)",
  },
  {
    name: "INDIRECT",
    category: "Lookup",
    description: "Returns reference from text string",
    syntax: "INDIRECT(ref_text, [a1])",
    params: [
      { name: "ref_text", description: "Cell reference as text" },
      {
        name: "a1",
        description: "TRUE for A1 style, FALSE for R1C1",
        optional: true,
      },
    ],
    example: '=INDIRECT("A" & B1)',
  },
  {
    name: "ROW",
    category: "Lookup",
    description: "Returns row number of a reference",
    syntax: "ROW([reference])",
    params: [
      { name: "reference", description: "Cell reference", optional: true },
    ],
    example: "=ROW(A5)",
  },
  {
    name: "COLUMN",
    category: "Lookup",
    description: "Returns column number of a reference",
    syntax: "COLUMN([reference])",
    params: [
      { name: "reference", description: "Cell reference", optional: true },
    ],
    example: "=COLUMN(C1)",
  },
  {
    name: "ROWS",
    category: "Lookup",
    description: "Returns number of rows in a range",
    syntax: "ROWS(array)",
    params: [{ name: "array", description: "Range to count" }],
    example: "=ROWS(A1:A10)",
  },
  {
    name: "COLUMNS",
    category: "Lookup",
    description: "Returns number of columns in a range",
    syntax: "COLUMNS(array)",
    params: [{ name: "array", description: "Range to count" }],
    example: "=COLUMNS(A1:D1)",
  },

  // Date functions
  {
    name: "TODAY",
    category: "Date",
    description: "Returns the current date",
    syntax: "TODAY()",
    params: [],
    example: "=TODAY()",
  },
  {
    name: "NOW",
    category: "Date",
    description: "Returns the current date and time",
    syntax: "NOW()",
    params: [],
    example: "=NOW()",
  },
  {
    name: "DATE",
    category: "Date",
    description: "Creates a date from year, month, day",
    syntax: "DATE(year, month, day)",
    params: [
      { name: "year", description: "Year number" },
      { name: "month", description: "Month number (1-12)" },
      { name: "day", description: "Day number" },
    ],
    example: "=DATE(2024, 1, 15)",
  },
  {
    name: "YEAR",
    category: "Date",
    description: "Returns the year from a date",
    syntax: "YEAR(serial_number)",
    params: [{ name: "serial_number", description: "Date value" }],
    example: "=YEAR(A1)",
  },
  {
    name: "MONTH",
    category: "Date",
    description: "Returns the month from a date (1-12)",
    syntax: "MONTH(serial_number)",
    params: [{ name: "serial_number", description: "Date value" }],
    example: "=MONTH(A1)",
  },
  {
    name: "DAY",
    category: "Date",
    description: "Returns the day from a date (1-31)",
    syntax: "DAY(serial_number)",
    params: [{ name: "serial_number", description: "Date value" }],
    example: "=DAY(A1)",
  },
  {
    name: "WEEKDAY",
    category: "Date",
    description: "Returns day of week (1-7)",
    syntax: "WEEKDAY(serial_number, [return_type])",
    params: [
      { name: "serial_number", description: "Date value" },
      {
        name: "return_type",
        description: "1=Sun-Sat, 2=Mon-Sun, 3=Mon=0",
        optional: true,
      },
    ],
    example: "=WEEKDAY(A1)",
  },
  {
    name: "HOUR",
    category: "Date",
    description: "Returns hour from a time (0-23)",
    syntax: "HOUR(serial_number)",
    params: [{ name: "serial_number", description: "Time value" }],
    example: "=HOUR(A1)",
  },
  {
    name: "MINUTE",
    category: "Date",
    description: "Returns minute from a time (0-59)",
    syntax: "MINUTE(serial_number)",
    params: [{ name: "serial_number", description: "Time value" }],
    example: "=MINUTE(A1)",
  },
  {
    name: "SECOND",
    category: "Date",
    description: "Returns second from a time (0-59)",
    syntax: "SECOND(serial_number)",
    params: [{ name: "serial_number", description: "Time value" }],
    example: "=SECOND(A1)",
  },
  {
    name: "DATEDIF",
    category: "Date",
    description: "Calculates difference between dates",
    syntax: "DATEDIF(start_date, end_date, unit)",
    params: [
      { name: "start_date", description: "Start date" },
      { name: "end_date", description: "End date" },
      { name: "unit", description: '"Y", "M", "D", "MD", "YM", "YD"' },
    ],
    example: '=DATEDIF(A1, B1, "D")',
  },
  {
    name: "EDATE",
    category: "Date",
    description: "Adds months to a date",
    syntax: "EDATE(start_date, months)",
    params: [
      { name: "start_date", description: "Starting date" },
      { name: "months", description: "Months to add" },
    ],
    example: "=EDATE(A1, 3)",
  },
  {
    name: "EOMONTH",
    category: "Date",
    description: "Returns end of month date",
    syntax: "EOMONTH(start_date, months)",
    params: [
      { name: "start_date", description: "Starting date" },
      { name: "months", description: "Months to add" },
    ],
    example: "=EOMONTH(A1, 0)",
  },
  {
    name: "NETWORKDAYS",
    category: "Date",
    description: "Returns number of working days between dates",
    syntax: "NETWORKDAYS(start_date, end_date, [holidays])",
    params: [
      { name: "start_date", description: "Start date" },
      { name: "end_date", description: "End date" },
      {
        name: "holidays",
        description: "Range of holiday dates",
        optional: true,
      },
    ],
    example: "=NETWORKDAYS(A1, B1)",
  },
];

// Create a map for quick lookup
export const FUNCTION_MAP = new Map<string, FunctionDef>(
  FUNCTIONS.map((f) => [f.name, f]),
);

// Get all available functions
export function getAllFunctions(): FunctionDef[] {
  return FUNCTIONS;
}

// Get function suggestions based on partial input
export function getFunctionSuggestions(
  input: string,
  limit = 8,
): FunctionDef[] {
  const search = input.toUpperCase();

  // Exact matches first, then starts-with, then contains
  const exact: FunctionDef[] = [];
  const startsWith: FunctionDef[] = [];
  const contains: FunctionDef[] = [];

  for (const fn of FUNCTIONS) {
    if (fn.name === search) {
      exact.push(fn);
    } else if (fn.name.startsWith(search)) {
      startsWith.push(fn);
    } else if (fn.name.includes(search)) {
      contains.push(fn);
    }
  }

  return [...exact, ...startsWith, ...contains].slice(0, limit);
}

// Extract function name being typed at cursor position
export function extractFunctionAtCursor(
  formula: string,
  cursorPos: number,
): { name: string; start: number } | null {
  if (!formula.startsWith("=")) return null;

  // Find the start of the current function name (after = or operator)
  let start = cursorPos - 1;
  while (start >= 0 && /[A-Za-z]/.test(formula[start])) {
    start--;
  }
  start++; // Move past the non-letter character

  // Extract the function name
  const name = formula.substring(start, cursorPos);

  // Only return if we have at least 2 characters (to avoid matching single letters like cell refs A, B, etc.)
  // and we're not inside a completed function
  if (name.length >= 2 && /^[A-Za-z]+$/.test(name)) {
    // Check if next char is not '(' - if it is, function is already complete
    if (cursorPos < formula.length && formula[cursorPos] === "(") {
      return null;
    }
    // Don't match if preceded by a cell reference pattern (letter followed by digit)
    // This prevents matching "A9" as a function when it's part of a cell reference
    if (start > 1) {
      const beforeStart = formula[start - 1];
      if (/[0-9:]/.test(beforeStart)) {
        return null; // Part of a cell reference like A1 or range like A1:B
      }
    }
    return { name, start };
  }

  return null;
}

// Find which function we're currently inside (for parameter hints)
export function findCurrentFunction(
  formula: string,
  cursorPos: number,
): { fn: FunctionDef; paramIndex: number } | null {
  if (!formula.startsWith("=")) return null;

  // Work backwards from cursor to find opening paren and function name
  let parenDepth = 0;
  let commaCount = 0;
  let i = cursorPos - 1;

  while (i >= 0) {
    const char = formula[i];

    if (char === ")") {
      parenDepth++;
    } else if (char === "(") {
      if (parenDepth === 0) {
        // Found our function's opening paren
        // Now find the function name
        let nameEnd = i;
        let nameStart = i - 1;
        while (nameStart >= 0 && /[A-Za-z]/.test(formula[nameStart])) {
          nameStart--;
        }
        nameStart++;

        const fnName = formula.substring(nameStart, nameEnd).toUpperCase();
        const fn = FUNCTION_MAP.get(fnName);

        if (fn) {
          return { fn, paramIndex: commaCount };
        }
        return null;
      }
      parenDepth--;
    } else if (char === "," && parenDepth === 0) {
      commaCount++;
    }

    i--;
  }

  return null;
}
