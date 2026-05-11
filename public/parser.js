// ═══════════════════════════════════════════════
//  PARSER — Recursive Descent, produces AST
// ═══════════════════════════════════════════════
class Parser {
  constructor(tokens) { this.tokens = tokens; this.pos = 0; }
  peek() { return this.tokens[this.pos]; }
  prev() { return this.tokens[this.pos - 1]; }
  advance() { const t = this.tokens[this.pos++]; return t; }
  check(type, val) { const t = this.peek(); return val ? t.type === type && t.value === val : t.type === type; }
  match(type, val) { if (this.check(type, val)) { this.advance(); return true; } return false; }
  expect(type, val) {
    if (this.check(type, val)) return this.advance();
    const t = this.peek();
    throw new Error(`Parse error at line ${t.line}: expected '${val||type}' but got '${t.value}' (${t.type})`);
  }
  atEnd() { return this.peek().type === TokenType.EOF; }

  parse() {
    if (this.match(TokenType.KEYWORD, 'package')) {
      while (!this.check(TokenType.SEMICOLON) && !this.atEnd()) this.advance();
      this.match(TokenType.SEMICOLON);
    }
    const imports = [];
    while (this.check(TokenType.KEYWORD, 'import')) imports.push(this.parseImport());
    const classes = [];
    while (!this.atEnd()) classes.push(this.parseClass());
    return { type: 'Program', imports, classes };
  }

  parseImport() {
    this.advance(); // import
    let path = '';
    while (!this.check(TokenType.SEMICOLON)) path += this.advance().value;
    this.expect(TokenType.SEMICOLON);
    return { type: 'ImportDecl', path };
  }

  parseClass() {
    const mods = this.parseModifiers();
    this.expect(TokenType.KEYWORD, 'class');
    const name = this.advance().value;
    let parent = null;
    if (this.match(TokenType.KEYWORD, 'extends')) parent = this.advance().value;
    // skip implements
    if (this.match(TokenType.KEYWORD, 'implements')) { while (!this.check(TokenType.LBRACE)) this.advance(); }
    this.expect(TokenType.LBRACE);
    const members = [];
    while (!this.check(TokenType.RBRACE) && !this.atEnd()) {
      members.push(this.parseMember(name));
    }
    this.expect(TokenType.RBRACE);
    return { type: 'ClassDecl', name, parent, mods, members, line: this.prev().line };
  }

  parseModifiers() {
    const mods = [];
    while (this.check(TokenType.KEYWORD) && ['public','private','protected','static','final','abstract'].includes(this.peek().value)) {
      mods.push(this.advance().value);
    }
    return mods;
  }

  parseType() {
    let name = this.advance().value;
    // generic <T>
    if (this.match(TokenType.LT)) {
      name += '<';
      let depth = 1;
      while (depth > 0 && !this.atEnd()) {
        const t = this.advance();
        if (t.type === TokenType.LT) depth++;
        else if (t.type === TokenType.GT) depth--;
        name += t.value;
      }
    }
    while (this.check(TokenType.LBRACKET) && this.tokens[this.pos+1]?.type === TokenType.RBRACKET) {
      this.advance(); this.advance(); name += '[]';
    }
    return name;
  }

  parseMember(className) {
    const line = this.peek().line;
    const mods = this.parseModifiers();

    // Constructor: ClassName(...)
    if (this.peek().value === className && this.tokens[this.pos+1]?.type === TokenType.LPAREN) {
      this.advance();
      return this.parseMethod(className, mods, 'void', true, line);
    }

    const typeName = this.parseType();

    // Method: type name(...)
    if (this.check(TokenType.IDENTIFIER) && this.tokens[this.pos+1]?.type === TokenType.LPAREN) {
      const name = this.advance().value;
      return this.parseMethod(name, mods, typeName, false, line);
    }
    // main special case
    if (this.peek().value === 'main' && this.tokens[this.pos+1]?.type === TokenType.LPAREN) {
      const name = this.advance().value;
      return this.parseMethod(name, mods, typeName, false, line);
    }

    // Field: type name = expr;  or type name;
    const name = this.advance().value;
    let init = null;
    if (this.match(TokenType.ASSIGN)) init = this.parseExpression();
    this.expect(TokenType.SEMICOLON);
    return { type: 'FieldDecl', fieldType: typeName, name, init, mods, line };
  }

  parseMethod(name, mods, retType, isCtor, line) {
    this.expect(TokenType.LPAREN);
    const params = [];
    while (!this.check(TokenType.RPAREN) && !this.atEnd()) {
      let pType = this.parseType();
      const pName = this.advance().value;
      while (this.check(TokenType.LBRACKET) && this.tokens[this.pos+1]?.type === TokenType.RBRACKET) {
          this.advance(); this.advance(); pType += '[]';
      }
      params.push({ type: pType, name: pName });
      if (!this.check(TokenType.RPAREN)) this.expect(TokenType.COMMA);
    }
    this.expect(TokenType.RPAREN);
    // throws clause
    if (this.match(TokenType.KEYWORD, 'throws')) { while (!this.check(TokenType.LBRACE)) this.advance(); }
    const body = this.parseBlock();
    return { type: 'MethodDecl', name, retType, params, mods, isCtor, body, line };
  }

  parseBlock() {
    const line = this.peek().line;
    this.expect(TokenType.LBRACE);
    const stmts = [];
    while (!this.check(TokenType.RBRACE) && !this.atEnd()) stmts.push(this.parseStatement());
    this.expect(TokenType.RBRACE);
    return { type: 'Block', stmts, line };
  }

  parseStatement() {
    const t = this.peek();
    if (t.type === TokenType.LBRACE) return this.parseBlock();
    if (t.type === TokenType.KEYWORD) {
      switch (t.value) {
        case 'if': return this.parseIf();
        case 'for': return this.parseFor();
        case 'while': return this.parseWhile();
        case 'do': return this.parseDoWhile();
        case 'return': return this.parseReturn();
        case 'break': this.advance(); this.expect(TokenType.SEMICOLON); return { type: 'BreakStmt', line: t.line };
        case 'continue': this.advance(); this.expect(TokenType.SEMICOLON); return { type: 'ContinueStmt', line: t.line };
        case 'try': return this.parseTryCatch();
        case 'throw': return this.parseThrow();
        case 'switch': return this.parseSwitch();
        case 'int': case 'double': case 'float': case 'long': case 'short': case 'byte':
        case 'char': case 'boolean': case 'String': case 'void':
          return this.parseVarDeclOrExprStmt();
        case 'final': return this.parseVarDeclOrExprStmt();
        case 'System': case 'this': case 'super': case 'new':
          return this.parseExpressionStmt();
        default:
          // Could be a type name for variable declaration
          if (this.isTypeLookahead()) return this.parseVarDeclOrExprStmt();
          return this.parseExpressionStmt();
      }
    }
    if (t.type === TokenType.IDENTIFIER) {
      if (this.isTypeLookahead()) return this.parseVarDeclOrExprStmt();
      return this.parseExpressionStmt();
    }
    return this.parseExpressionStmt();
  }

  isTypeLookahead() {
    // Save pos, check if this looks like: Type name = ... or Type name;
    const save = this.pos;
    try {
      // skip modifiers
      while (this.check(TokenType.KEYWORD) && ['final'].includes(this.peek().value)) this.advance();
      if (!this.check(TokenType.KEYWORD) && !this.check(TokenType.IDENTIFIER)) return false;
      this.advance(); // type name
      // skip generics
      if (this.check(TokenType.LT)) { let d=1; this.advance(); while(d>0&&!this.atEnd()){if(this.check(TokenType.LT))d++;if(this.check(TokenType.GT))d--;this.advance();}}
      // skip array brackets
      while (this.check(TokenType.LBRACKET) && this.tokens[this.pos+1]?.type === TokenType.RBRACKET) { this.advance(); this.advance(); }
      const isDecl = this.check(TokenType.IDENTIFIER);
      return isDecl;
    } finally { this.pos = save; }
  }

  parseVarDeclOrExprStmt() {
    const line = this.peek().line;
    const mods = [];
    if (this.check(TokenType.KEYWORD, 'final')) { mods.push(this.advance().value); }
    let typeName = this.parseType();
    // Check for var name
    if (this.check(TokenType.IDENTIFIER)) {
      const name = this.advance().value;
      // handle arr1[]
      while (this.check(TokenType.LBRACKET) && this.tokens[this.pos+1]?.type === TokenType.RBRACKET) {
          this.advance(); this.advance(); typeName += '[]';
      }
      let init = null;
      if (this.match(TokenType.ASSIGN)) init = this.parseExpression();
      this.expect(TokenType.SEMICOLON);
      return { type: 'VarDecl', varType: typeName, name, init, mods, line };
    }
    // Not a decl, backtrack and parse as expr -- shouldn't normally happen
    this.pos -= 1;
    return this.parseExpressionStmt();
  }

  parseExpressionStmt() {
    const line = this.peek().line;
    const expr = this.parseExpression();
    this.expect(TokenType.SEMICOLON);
    return { type: 'ExprStmt', expr, line };
  }

  parseIf() {
    const line = this.peek().line;
    this.advance(); // if
    this.expect(TokenType.LPAREN);
    const cond = this.parseExpression();
    this.expect(TokenType.RPAREN);
    const then = this.check(TokenType.LBRACE) ? this.parseBlock() : this.parseStatement();
    let els = null;
    if (this.match(TokenType.KEYWORD, 'else')) {
      els = this.check(TokenType.KEYWORD, 'if') ? this.parseIf() : (this.check(TokenType.LBRACE) ? this.parseBlock() : this.parseStatement());
    }
    return { type: 'IfStmt', cond, then, els, line };
  }

  parseFor() {
    const line = this.peek().line;
    this.advance(); // for
    this.expect(TokenType.LPAREN);
    // Enhanced for: for (Type var : expr)
    const save = this.pos;
    let isEnhanced = false;
    try {
      if (this.check(TokenType.KEYWORD) || this.check(TokenType.IDENTIFIER)) {
        const t = this.parseType();
        if (this.check(TokenType.IDENTIFIER)) {
          const n = this.advance().value;
          if (this.check(TokenType.COLON)) { isEnhanced = true; }
        }
      }
    } catch(e) {}
    this.pos = save;

    if (isEnhanced) {
      const vType = this.parseType();
      const vName = this.advance().value;
      this.expect(TokenType.COLON);
      const iter = this.parseExpression();
      this.expect(TokenType.RPAREN);
      const body = this.check(TokenType.LBRACE) ? this.parseBlock() : this.parseStatement();
      return { type: 'ForEachStmt', varType: vType, varName: vName, iterable: iter, body, line };
    }

    let init = null;
    if (!this.check(TokenType.SEMICOLON)) {
      if (this.isTypeLookahead()) {
        const vType = this.parseType();
        const vName = this.advance().value;
        let vInit = null;
        if (this.match(TokenType.ASSIGN)) vInit = this.parseExpression();
        init = { type: 'VarDecl', varType: vType, name: vName, init: vInit, line };
      } else {
        init = { type: 'ExprStmt', expr: this.parseExpression(), line };
      }
    }
    this.expect(TokenType.SEMICOLON);
    const cond = this.check(TokenType.SEMICOLON) ? null : this.parseExpression();
    this.expect(TokenType.SEMICOLON);
    const update = this.check(TokenType.RPAREN) ? null : this.parseExpression();
    this.expect(TokenType.RPAREN);
    const body = this.check(TokenType.LBRACE) ? this.parseBlock() : this.parseStatement();
    return { type: 'ForStmt', init, cond, update, body, line };
  }

  parseWhile() {
    const line = this.peek().line;
    this.advance();
    this.expect(TokenType.LPAREN);
    const cond = this.parseExpression();
    this.expect(TokenType.RPAREN);
    const body = this.check(TokenType.LBRACE) ? this.parseBlock() : this.parseStatement();
    return { type: 'WhileStmt', cond, body, line };
  }

  parseDoWhile() {
    const line = this.peek().line;
    this.advance(); // do
    const body = this.parseBlock();
    this.expect(TokenType.KEYWORD, 'while');
    this.expect(TokenType.LPAREN);
    const cond = this.parseExpression();
    this.expect(TokenType.RPAREN);
    this.expect(TokenType.SEMICOLON);
    return { type: 'DoWhileStmt', body, cond, line };
  }

  parseReturn() {
    const line = this.peek().line;
    this.advance();
    let value = null;
    if (!this.check(TokenType.SEMICOLON)) value = this.parseExpression();
    this.expect(TokenType.SEMICOLON);
    return { type: 'ReturnStmt', value, line };
  }

  parseTryCatch() {
    const line = this.peek().line;
    this.advance(); // try
    const tryBlock = this.parseBlock();
    const catches = [];
    while (this.match(TokenType.KEYWORD, 'catch')) {
      this.expect(TokenType.LPAREN);
      const exType = this.advance().value;
      const exName = this.advance().value;
      this.expect(TokenType.RPAREN);
      const block = this.parseBlock();
      catches.push({ exType, exName, block, line: this.prev().line });
    }
    let fin = null;
    if (this.match(TokenType.KEYWORD, 'finally')) fin = this.parseBlock();
    return { type: 'TryCatchStmt', tryBlock, catches, fin, line };
  }

  parseThrow() {
    const line = this.peek().line;
    this.advance();
    const expr = this.parseExpression();
    this.expect(TokenType.SEMICOLON);
    return { type: 'ThrowStmt', expr, line };
  }

  parseSwitch() {
    const line = this.peek().line;
    this.advance();
    this.expect(TokenType.LPAREN);
    const expr = this.parseExpression();
    this.expect(TokenType.RPAREN);
    this.expect(TokenType.LBRACE);
    const cases = [];
    while (!this.check(TokenType.RBRACE) && !this.atEnd()) {
      if (this.match(TokenType.KEYWORD, 'case')) {
        const val = this.parseExpression();
        this.expect(TokenType.COLON);
        const stmts = [];
        while (!this.check(TokenType.KEYWORD, 'case') && !this.check(TokenType.KEYWORD, 'default') && !this.check(TokenType.RBRACE)) {
          stmts.push(this.parseStatement());
        }
        cases.push({ type: 'case', value: val, stmts });
      } else if (this.match(TokenType.KEYWORD, 'default')) {
        this.expect(TokenType.COLON);
        const stmts = [];
        while (!this.check(TokenType.KEYWORD, 'case') && !this.check(TokenType.RBRACE)) {
          stmts.push(this.parseStatement());
        }
        cases.push({ type: 'default', stmts });
      }
    }
    this.expect(TokenType.RBRACE);
    return { type: 'SwitchStmt', expr, cases, line };
  }

  // ─── Expression Parsing (Pratt-style precedence) ───
  parseExpression() { return this.parseAssignment(); }

  parseAssignment() {
    const expr = this.parseTernary();
    if (this.check(TokenType.ASSIGN) || this.check(TokenType.PLUS_ASSIGN) || this.check(TokenType.MINUS_ASSIGN) ||
        this.check(TokenType.STAR_ASSIGN) || this.check(TokenType.SLASH_ASSIGN) || this.check(TokenType.PERCENT_ASSIGN)) {
      const op = this.advance().value;
      const right = this.parseAssignment();
      return { type: 'AssignExpr', target: expr, op, value: right, line: expr.line };
    }
    return expr;
  }

  parseTernary() {
    let expr = this.parseOr();
    if (this.match(TokenType.QUESTION)) {
      const then = this.parseExpression();
      this.expect(TokenType.COLON);
      const els = this.parseTernary();
      return { type: 'TernaryExpr', cond: expr, then, els, line: expr.line };
    }
    return expr;
  }

  parseOr() { return this.parseBinaryLeft(() => this.parseAnd(), [TokenType.OR]); }
  parseAnd() { return this.parseBinaryLeft(() => this.parseEquality(), [TokenType.AND]); }
  parseEquality() { return this.parseBinaryLeft(() => this.parseComparison(), [TokenType.EQ, TokenType.NEQ]); }
  parseComparison() {
    let left = this.parseAddition();
    while (this.check(TokenType.LT) || this.check(TokenType.GT) || this.check(TokenType.LTE) || this.check(TokenType.GTE) ||
           this.check(TokenType.KEYWORD, 'instanceof')) {
      const op = this.advance().value;
      const right = op === 'instanceof' ? { type: 'Literal', value: this.advance().value, line: this.prev().line } : this.parseAddition();
      left = { type: 'BinaryExpr', op, left, right, line: left.line };
    }
    return left;
  }
  parseAddition() { return this.parseBinaryLeft(() => this.parseMultiplication(), [TokenType.PLUS, TokenType.MINUS]); }
  parseMultiplication() { return this.parseBinaryLeft(() => this.parseUnary(), [TokenType.STAR, TokenType.SLASH, TokenType.PERCENT]); }

  parseBinaryLeft(parseFn, ops) {
    let left = parseFn();
    while (ops.some(op => this.check(op))) {
      const opTok = this.advance();
      const right = parseFn();
      left = { type: 'BinaryExpr', op: opTok.value, left, right, line: left.line };
    }
    return left;
  }

  parseUnary() {
    if (this.check(TokenType.NOT) || this.check(TokenType.MINUS)) {
      const op = this.advance().value;
      return { type: 'UnaryExpr', op, expr: this.parseUnary(), prefix: true, line: this.prev().line };
    }
    if (this.check(TokenType.PLUSPLUS) || this.check(TokenType.MINUSMINUS)) {
      const op = this.advance().value;
      return { type: 'UnaryExpr', op, expr: this.parseUnary(), prefix: true, line: this.prev().line };
    }
    // Cast: (int) expr  or (String) expr
    if (this.check(TokenType.LPAREN)) {
      const save = this.pos;
      this.advance();
      if ((this.check(TokenType.KEYWORD) || this.check(TokenType.IDENTIFIER)) && this.tokens[this.pos+1]?.type === TokenType.RPAREN) {
        const castType = this.advance().value;
        this.advance(); // )
        const expr = this.parseUnary();
        return { type: 'CastExpr', castType, expr, line: expr.line };
      }
      this.pos = save;
    }
    return this.parsePostfix();
  }

  parsePostfix() {
    let expr = this.parsePrimary();
    while (true) {
      if (this.check(TokenType.PLUSPLUS) || this.check(TokenType.MINUSMINUS)) {
        const op = this.advance().value;
        expr = { type: 'UnaryExpr', op, expr, prefix: false, line: expr.line };
      } else if (this.match(TokenType.DOT)) {
        const member = this.advance().value;
        if (this.check(TokenType.LPAREN)) {
          this.advance();
          const args = this.parseArgList();
          this.expect(TokenType.RPAREN);
          expr = { type: 'MethodCall', object: expr, method: member, args, line: expr.line };
        } else {
          expr = { type: 'FieldAccess', object: expr, field: member, line: expr.line };
        }
      } else if (this.match(TokenType.LBRACKET)) {
        const index = this.parseExpression();
        this.expect(TokenType.RBRACKET);
        expr = { type: 'ArrayAccess', array: expr, index, line: expr.line };
      } else break;
    }
    return expr;
  }

  parsePrimary() {
    const t = this.peek();
    // Literals
    if (t.type === TokenType.NUMBER) { this.advance(); return { type: 'Literal', value: parseFloat(t.value), line: t.line }; }
    if (t.type === TokenType.STRING) { this.advance(); return { type: 'Literal', value: t.value, line: t.line }; }
    if (t.type === TokenType.CHAR) { this.advance(); return { type: 'Literal', value: t.value, line: t.line }; }
    if (t.type === TokenType.BOOLEAN) { this.advance(); return { type: 'Literal', value: t.value === 'true', line: t.line }; }
    if (t.type === TokenType.NULL) { this.advance(); return { type: 'Literal', value: null, line: t.line }; }

    // this / super
    if (t.type === TokenType.KEYWORD && t.value === 'this') { this.advance(); return { type: 'ThisExpr', line: t.line }; }
    if (t.type === TokenType.KEYWORD && t.value === 'super') { this.advance(); return { type: 'SuperExpr', line: t.line }; }

    // new
    if (t.type === TokenType.KEYWORD && t.value === 'new') { return this.parseNew(); }

    // Parenthesized expr
    if (t.type === TokenType.LPAREN) {
      this.advance();
      const expr = this.parseExpression();
      this.expect(TokenType.RPAREN);
      return expr;
    }

    // System special
    if (t.type === TokenType.KEYWORD && t.value === 'System') {
      this.advance();
      let expr = { type: 'Identifier', name: 'System', line: t.line };
      // chain .out.println etc via postfix
      while (this.match(TokenType.DOT)) {
        const member = this.advance().value;
        if (this.check(TokenType.LPAREN)) {
          this.advance();
          const args = this.parseArgList();
          this.expect(TokenType.RPAREN);
          expr = { type: 'MethodCall', object: expr, method: member, args, line: t.line };
        } else {
          expr = { type: 'FieldAccess', object: expr, field: member, line: t.line };
        }
      }
      return expr;
    }

    // Scanner keyword as identifier
    if (t.type === TokenType.KEYWORD && t.value === 'Scanner') {
      this.advance();
      return { type: 'Identifier', name: 'Scanner', line: t.line };
    }

    // String keyword as type reference
    if (t.type === TokenType.KEYWORD && ['String','int','double','float','long','short','byte','char','boolean'].includes(t.value)) {
      this.advance();
      return { type: 'Identifier', name: t.value, line: t.line };
    }

    // Identifier (variable, method call, class name)
    if (t.type === TokenType.IDENTIFIER) {
      this.advance();
      if (this.check(TokenType.LPAREN)) {
        this.advance();
        const args = this.parseArgList();
        this.expect(TokenType.RPAREN);
        return { type: 'FuncCall', name: t.value, args, line: t.line };
      }
      return { type: 'Identifier', name: t.value, line: t.line };
    }

    throw new Error(`Parse error at line ${t.line}: unexpected token '${t.value}' (${t.type})`);
  }

  parseNew() {
    const line = this.peek().line;
    this.advance(); // new
    const className = this.advance().value;
    // Array: new int[size]  or  new int[]{...}
    if (this.check(TokenType.LBRACKET)) {
      const dims = [];
      while (this.match(TokenType.LBRACKET)) {
        if (this.check(TokenType.RBRACKET)) { this.advance(); dims.push(null); }
        else { dims.push(this.parseExpression()); this.expect(TokenType.RBRACKET); }
      }
      let init = null;
      if (this.check(TokenType.LBRACE)) init = this.parseArrayInit();
      return { type: 'NewArrayExpr', elemType: className, dims, init, line };
    }
    // Object: new ClassName(args)
    this.expect(TokenType.LPAREN);
    const args = this.parseArgList();
    this.expect(TokenType.RPAREN);
    return { type: 'NewExpr', className, args, line };
  }

  parseArrayInit() {
    this.expect(TokenType.LBRACE);
    const elems = [];
    while (!this.check(TokenType.RBRACE) && !this.atEnd()) {
      if (this.check(TokenType.LBRACE)) elems.push(this.parseArrayInit());
      else elems.push(this.parseExpression());
      if (!this.check(TokenType.RBRACE)) this.expect(TokenType.COMMA);
    }
    this.expect(TokenType.RBRACE);
    return { type: 'ArrayInit', elems, line: this.prev().line };
  }

  parseArgList() {
    const args = [];
    while (!this.check(TokenType.RPAREN) && !this.atEnd()) {
      args.push(this.parseExpression());
      if (!this.check(TokenType.RPAREN)) this.expect(TokenType.COMMA);
    }
    return args;
  }
}
