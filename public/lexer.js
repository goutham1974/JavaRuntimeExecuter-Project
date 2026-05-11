// ═══════════════════════════════════════════════
//  LEXER — Java Tokenizer
// ═══════════════════════════════════════════════
const TokenType = {
  // Literals
  NUMBER: 'NUMBER', STRING: 'STRING', CHAR: 'CHAR', BOOLEAN: 'BOOLEAN', NULL: 'NULL',
  // Identifiers & Keywords
  IDENTIFIER: 'IDENTIFIER', KEYWORD: 'KEYWORD',
  // Operators
  PLUS: '+', MINUS: '-', STAR: '*', SLASH: '/', PERCENT: '%',
  ASSIGN: '=', EQ: '==', NEQ: '!=', LT: '<', GT: '>', LTE: '<=', GTE: '>=',
  AND: '&&', OR: '||', NOT: '!', BITAND: '&', BITOR: '|',
  PLUSPLUS: '++', MINUSMINUS: '--',
  PLUS_ASSIGN: '+=', MINUS_ASSIGN: '-=', STAR_ASSIGN: '*=', SLASH_ASSIGN: '/=', PERCENT_ASSIGN: '%=',
  // Delimiters
  LPAREN: '(', RPAREN: ')', LBRACE: '{', RBRACE: '}', LBRACKET: '[', RBRACKET: ']',
  SEMICOLON: ';', COMMA: ',', DOT: '.', COLON: ':', QUESTION: '?',
  // Special
  EOF: 'EOF', ARROW: '->'
};

const KEYWORDS = new Set([
  'abstract','assert','boolean','break','byte','case','catch','char','class','const',
  'continue','default','do','double','else','enum','extends','final','finally','float',
  'for','goto','if','implements','import','instanceof','int','interface','long','native',
  'new','package','private','protected','public','return','short','static','strictfp',
  'super','switch','synchronized','this','throw','throws','transient','try','void',
  'volatile','while','String','System','Scanner'
]);

class Token {
  constructor(type, value, line, col) {
    this.type = type;
    this.value = value;
    this.line = line;
    this.col = col;
  }
}

class Lexer {
  constructor(source) {
    this.source = source;
    this.pos = 0;
    this.line = 1;
    this.col = 1;
    this.tokens = [];
  }

  peek() { return this.pos < this.source.length ? this.source[this.pos] : '\0'; }
  peekAt(offset) { return this.pos + offset < this.source.length ? this.source[this.pos + offset] : '\0'; }
  advance() {
    const ch = this.source[this.pos++];
    if (ch === '\n') { this.line++; this.col = 1; } else { this.col++; }
    return ch;
  }

  tokenize() {
    while (this.pos < this.source.length) {
      this.skipWhitespaceAndComments();
      if (this.pos >= this.source.length) break;

      const ch = this.peek();
      const startLine = this.line, startCol = this.col;

      // String literal
      if (ch === '"') { this.readString(startLine, startCol); continue; }
      // Char literal
      if (ch === "'" && this.peekAt(2) === "'") { this.readChar(startLine, startCol); continue; }
      // Number
      if (this.isDigit(ch) || (ch === '.' && this.isDigit(this.peekAt(1)))) {
        this.readNumber(startLine, startCol); continue;
      }
      // Identifier / Keyword
      if (this.isAlpha(ch)) { this.readIdentifier(startLine, startCol); continue; }
      // Operators and delimiters
      this.readOperator(startLine, startCol);
    }
    this.tokens.push(new Token(TokenType.EOF, '', this.line, this.col));
    return this.tokens;
  }

  skipWhitespaceAndComments() {
    while (this.pos < this.source.length) {
      const ch = this.peek();
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') { this.advance(); continue; }
      // Single-line comment
      if (ch === '/' && this.peekAt(1) === '/') {
        while (this.pos < this.source.length && this.peek() !== '\n') this.advance();
        continue;
      }
      // Multi-line comment
      if (ch === '/' && this.peekAt(1) === '*') {
        this.advance(); this.advance();
        while (this.pos < this.source.length && !(this.peek() === '*' && this.peekAt(1) === '/')) this.advance();
        if (this.pos < this.source.length) { this.advance(); this.advance(); }
        continue;
      }
      break;
    }
  }

  readString(sl, sc) {
    this.advance(); // opening "
    let val = '';
    while (this.pos < this.source.length && this.peek() !== '"') {
      if (this.peek() === '\\') {
        this.advance();
        const esc = this.advance();
        val += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc === '\\' ? '\\' : esc === '"' ? '"' : esc;
      } else {
        val += this.advance();
      }
    }
    if (this.pos < this.source.length) this.advance(); // closing "
    this.tokens.push(new Token(TokenType.STRING, val, sl, sc));
  }

  readChar(sl, sc) {
    this.advance(); // '
    const val = this.advance();
    this.advance(); // '
    this.tokens.push(new Token(TokenType.CHAR, val, sl, sc));
  }

  readNumber(sl, sc) {
    let num = '';
    let isFloat = false;
    while (this.pos < this.source.length && (this.isDigit(this.peek()) || this.peek() === '.')) {
      if (this.peek() === '.') {
        if (isFloat) break;
        isFloat = true;
      }
      num += this.advance();
    }
    // Skip type suffixes like f, d, L
    if (this.pos < this.source.length && 'fFdDlL'.includes(this.peek())) this.advance();
    this.tokens.push(new Token(TokenType.NUMBER, num, sl, sc));
  }

  readIdentifier(sl, sc) {
    let id = '';
    while (this.pos < this.source.length && this.isAlphaNumeric(this.peek())) id += this.advance();
    // Handle array bracket suffixes on type names (e.g. String[])
    if (id === 'true' || id === 'false') {
      this.tokens.push(new Token(TokenType.BOOLEAN, id, sl, sc));
    } else if (id === 'null') {
      this.tokens.push(new Token(TokenType.NULL, id, sl, sc));
    } else if (KEYWORDS.has(id)) {
      this.tokens.push(new Token(TokenType.KEYWORD, id, sl, sc));
    } else {
      this.tokens.push(new Token(TokenType.IDENTIFIER, id, sl, sc));
    }
  }

  readOperator(sl, sc) {
    const ch = this.advance();
    const nx = this.peek();
    const two = ch + nx;

    // Two-char operators
    const twoCharOps = { '==': TokenType.EQ, '!=': TokenType.NEQ, '<=': TokenType.LTE, '>=': TokenType.GTE,
      '&&': TokenType.AND, '||': TokenType.OR, '++': TokenType.PLUSPLUS, '--': TokenType.MINUSMINUS,
      '+=': TokenType.PLUS_ASSIGN, '-=': TokenType.MINUS_ASSIGN, '*=': TokenType.STAR_ASSIGN,
      '/=': TokenType.SLASH_ASSIGN, '%=': TokenType.PERCENT_ASSIGN, '->': TokenType.ARROW };
    if (twoCharOps[two]) { this.advance(); this.tokens.push(new Token(twoCharOps[two], two, sl, sc)); return; }

    // Single-char operators
    const oneCharOps = { '+': TokenType.PLUS, '-': TokenType.MINUS, '*': TokenType.STAR, '/': TokenType.SLASH,
      '%': TokenType.PERCENT, '=': TokenType.ASSIGN, '<': TokenType.LT, '>': TokenType.GT,
      '!': TokenType.NOT, '&': TokenType.BITAND, '|': TokenType.BITOR,
      '(': TokenType.LPAREN, ')': TokenType.RPAREN, '{': TokenType.LBRACE, '}': TokenType.RBRACE,
      '[': TokenType.LBRACKET, ']': TokenType.RBRACKET, ';': TokenType.SEMICOLON, ',': TokenType.COMMA,
      '.': TokenType.DOT, ':': TokenType.COLON, '?': TokenType.QUESTION };
    if (oneCharOps[ch]) { this.tokens.push(new Token(oneCharOps[ch], ch, sl, sc)); return; }
    // Skip unknown chars silently (e.g. @ annotations)
  }

  isDigit(ch) { return ch >= '0' && ch <= '9'; }
  isAlpha(ch) { return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$'; }
  isAlphaNumeric(ch) { return this.isAlpha(ch) || this.isDigit(ch); }
}
