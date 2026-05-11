# JVM Memory Simulator

An interactive web-based educational tool that simulates Java code execution with real-time memory visualization. Watch how your Java code uses the stack, heap, and garbage collection in action.

## 🌐 Live Demo

**Try it now!** Visit [jre-visualizer.netlify.app](https://jre-visualizer.netlify.app)

## 📖 About

### Project Vision
JVM Memory Simulator was created to bridge the gap between theoretical computer science education and practical understanding of how the Java Virtual Machine manages memory. Many developers use Java daily without fully understanding the memory mechanics beneath the surface.

### Why This Project?
- **Visual Learning**: Seeing memory allocation in real-time helps concepts stick better than reading documentation
- **Interactive Exploration**: Users can write code, execute it, and immediately see the results
- **Safe Environment**: Experiment with memory patterns without performance concerns
- **Educational Foundation**: Perfect for classroom settings, online courses, or self-study

### Key Highlights
- **Step-by-Step Debugging**: Execute code line-by-line and inspect state at each step
- **Real-Time Visualization**: Watch stack frames and heap objects as code executes
- **No Installation**: Open in any modern browser—no setup required
- **Open Source**: Built with educational transparency in mind

### Target Audience
- **Computer Science Students** learning about memory management
- **Java Developers** wanting to deepen their understanding of JVM internals
- **Educators** seeking interactive teaching tools
- **Interview Prepares** preparing for technical discussions about memory

## 🎯 Overview

JVM Memory Simulator is designed to help students and developers understand how the Java Virtual Machine manages memory during program execution. It provides:

- **Interactive Java Editor** with syntax highlighting and bracket matching
- **Step-by-Step Execution** allowing you to trace code line-by-line
- **Memory Visualization** showing stack frames, heap objects, and references
- **Breakpoint Support** for debugging and inspection
- **Variable Inspector** to track variable values across scopes
- **Light/Dark Theme** for comfortable viewing

## 🏗️ Architecture

### Core Components

#### 1. **Lexer** (`lexer.js`)
- Tokenizes Java source code into a stream of tokens
- Supports Java keywords, operators, literals, and delimiters
- Handles string/char literals with escape sequences
- Tracks line and column information for error reporting

**Key Classes:**
- `TokenType` - Enumeration of all supported token types
- `Token` - Represents a single lexical token
- `Lexer` - Main tokenization engine

#### 2. **Parser** (`parser.js`)
- Recursive descent parser that builds an Abstract Syntax Tree (AST)
- Parses Java class declarations, methods, fields, and statements
- Supports classes, constructors, method calls, variable declarations
- Constructs a hierarchical AST for interpreter execution

**Key Classes:**
- `Parser` - Main parsing engine
- Produces AST with nodes for classes, methods, statements, expressions

#### 3. **Interpreter** (`interpreter.js`)
- Walks the AST and executes Java code
- Manages scope chains for variable resolution
- Implements heap memory allocation with garbage collection
- Simulates call stack with activation frames
- Records execution steps for visualization

**Key Classes:**
- `Scope` - Represents variable scope (global, block, method)
- `Interpreter` - AST walker and execution engine
- Implements variable binding, object allocation, and method invocation

#### 4. **Web Interface** (`index.html`)
- CodeMirror integration for code editing
- Dark/light theme support with CSS custom properties
- Real-time output and error displays
- Memory visualization panels
- Responsive layout for desktop and tablet

#### 5. **Web Worker** (`worker.js`)
- Offloads code execution to background thread
- Prevents UI blocking during interpretation
- Communicates results back to main thread

#### 6. **Testing** (`test_parser.js`)
- Node.js test harness for lexer and parser validation
- Useful for offline testing during development

## 🚀 Getting Started

### Prerequisites
- Modern web browser (Chrome, Firefox, Safari, Edge)
- No installation required

### Usage

1. **Open the Application**
   - Open `index.html` in a web browser
   - Or serve the `public` directory with a web server
   - Or visit [jre-visualizer.netlify.app](https://jre-visualizer.netlify.app)

2. **Write Java Code**
   - Enter Java code in the editor
   - Supports classes, methods, loops, conditionals, object creation

3. **Execute Code**
   - Click "Run" to execute the entire program
   - Or use "Step" to execute one line at a time

4. **Inspect Memory**
   - View the **Stack** panel to see activation frames and local variables
   - View the **Heap** panel to see created objects and their fields
   - Watch **GC Marker** when garbage collection occurs

5. **Debug**
   - Set breakpoints by clicking line numbers
   - Use the Variable Inspector to monitor values
   - Provide Scanner input when prompted

## 📝 Supported Java Features

### Data Types
- `int`, `double`, `boolean`, `char`, `String`
- `null` references

### Declarations
- Class declarations with inheritance (`extends`)
- Field declarations (instance variables)
- Method declarations with parameters and return types
- Constructor declarations

### Statements
- Variable declarations and assignments
- If/else conditionals
- For and while loops
- Return statements
- Expression statements

### Expressions
- Arithmetic operators: `+`, `-`, `*`, `/`, `%`
- Comparison operators: `==`, `!=`, `<`, `>`, `<=`, `>=`
- Logical operators: `&&`, `||`, `!`
- Object creation: `new`
- Field access: `.`
- Method calls
- Compound assignments: `+=`, `-=`, etc.

### Standard Library
- `System.out.println()` - Output display
- `Scanner` input handling
- `String` type support

## 🎨 Theme Support

The application includes built-in light and dark themes:

- **Dark Theme** (Default) - Easy on the eyes for extended coding sessions
- **Light Theme** - High contrast for bright environments

Toggle themes using the theme switcher in the UI.

## 🔧 Development

### Project Structure
```
public/
├── index.html          # Main web interface
├── lexer.js           # Java tokenizer
├── parser.js          # AST builder
├── interpreter.js     # Execution engine
└── worker.js          # Background execution thread
```

### Adding New Features

To extend the simulator:

1. **New Token Types** - Add to `TokenType` in `lexer.js`
2. **New Grammar Rules** - Add parsing methods in `parser.js`
3. **New Execution Logic** - Add visitor methods in `interpreter.js`

## 📊 Memory Model

### Stack
- Stores activation frames for method calls
- Each frame contains local variables and parameters
- Automatically popped when methods return

### Heap
- Stores object instances created with `new`
- Each object has a unique heap ID (hid)
- Field values stored in object entries
- Objects eligible for garbage collection when unreachable

### Variable Storage
Variables store either:
- **Primitives** - Direct values (int, boolean, etc.)
- **References** - Pointers to heap objects
- **Null** - No reference

## ⚠️ Limitations

- Simplified Java subset (not full Java language)
- No generics, lambdas, or annotations
- No package system enforcement
- Single-threaded execution
- Simplified garbage collection model
- No exception handling implementation

## 🎓 Educational Use

Ideal for teaching:
- How JVMs manage memory
- Stack vs. heap concepts
- Method call mechanics
- Variable scope and lifetime
- Object creation and references
- Garbage collection basics

## 📄 License

Educational tool - Free to use and modify.

## 🤝 Contributing

Found a bug or want to enhance the simulator? Feel free to improve the codebase!

---

**Version:** 1.0  
**Website:** [jre-visualizer.netlify.app](https://jre-visualizer.netlify.app)  
**Repository:** [github.com/goutham1974/JavaRuntimeExecuter-Project](https://github.com/goutham1974/JavaRuntimeExecuter-Project)  
**Last Updated:** 2026
