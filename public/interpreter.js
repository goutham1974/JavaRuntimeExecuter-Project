// ═══════════════════════════════════════════════
//  INTERPRETER — AST Walker
// ═══════════════════════════════════════════════

class Scope {
  constructor(parent = null, name = "block") {
    this.parent = parent;
    this.vars = new Map(); // name -> { type, val, isRef, hid }
    this.name = name;
  }
  
  define(name, type, val, isRef = false, hid = null) {
    this.vars.set(name, { type, val, isRef, hid });
  }

  assign(name, val, isRef = false, hid = null) {
    if (this.vars.has(name)) {
      const v = this.vars.get(name);
      v.val = val; v.isRef = isRef; v.hid = hid;
      return true;
    }
    if (this.parent) return this.parent.assign(name, val, isRef, hid);
    return false;
  }

  get(name) {
    if (this.vars.has(name)) return this.vars.get(name);
    if (this.parent) return this.parent.get(name);
    return null;
  }
}

class Interpreter {
  constructor(ast, scannerValues, source) {
    this.ast = ast;
    this.scannerValues = scannerValues || {};
    this.source = source;
    this.steps = [];
    this.heap = new Map(); // hid -> { type, fields: {name->val} }
    this.classes = new Map(); // name -> ClassDecl
    this.addrC = 0x1000;
    this.hidC = 1;
    this.globals = new Scope(null, "global");
    this.currentScope = this.globals;
    this.currentFrame = null;
    this.callStack = [];
    
    // Control flow flags
    this.returnVal = null;
    this.isReturning = false;
    this.isBreaking = false;
    this.isContinuing = false;
    this.thrownEx = null;
  }

  mkAddr() { return '0x' + (this.addrC++).toString(16).toUpperCase().padStart(4, '0'); }
  mkHid() { return 'h' + (this.hidC++); }
  hexLine(n) { return '0x' + (n * 4).toString(16).toUpperCase().padStart(4, '0'); }
  
  addStep(type, desc, line, d = {}) {
    this.steps.push({ type, desc, line: line || 1, d });
  }

  getHeapObjByAddr(addr) {
    for (const [hid, obj] of this.heap.entries()) {
      if (obj.addr === addr) return { hid, obj };
    }
    return null;
  }

  allocateArray(elemType, dims, line) {
     if (dims.length === 0) return 'null';
     const size = dims[0] || 0;
     const hid = this.mkHid();
     const addr = this.mkAddr();
     const typeName = elemType + '[]'.repeat(dims.length);
     
     let fieldsObj = {};
     let fieldsArr = [];
     for (let i = 0; i < size; i++) {
        let val;
        if (dims.length > 1 && dims[1] !== null) {
            val = this.allocateArray(elemType, dims.slice(1), line);
        } else {
            if (elemType === 'int' || elemType === 'double' || elemType === 'long' || elemType === 'short' || elemType === 'byte') val = 0;
            else if (elemType === 'boolean') val = false;
            else val = 'null';
        }
        fieldsObj[`[${i}]`] = val;
        fieldsArr.push({ n: `[${i}]`, v: val, ref: dims.length > 1 || elemType === 'String' });
     }
     
     this.heap.set(hid, { type: typeName, addr, isArray: true, length: size, fields: fieldsObj });
     this.addStep('alloc', `alloc: ${typeName}@${addr}`, line, { hid, type: typeName, fields: fieldsArr, region: 'Eden', toVar: null, inFrame: this.currentFrame, addr });
     
     return addr;
  }

  allocateArrayInit(elems, line) {
      const hid = this.mkHid();
      const addr = this.mkAddr();
      let fieldsObj = {};
      let fieldsArr = [];
      const size = elems.length;
      for (let i = 0; i < size; i++) {
          const e = elems[i];
          let val;
          if (e.type === 'ArrayInit') {
              val = this.allocateArrayInit(e.elems, line);
          } else {
              val = this.evalExpr(e);
          }
          fieldsObj[`[${i}]`] = val;
          fieldsArr.push({ n: `[${i}]`, v: val, ref: false });
      }
      const typeName = 'Array';
      this.heap.set(hid, { type: typeName, addr, isArray: true, length: size, fields: fieldsObj });
      this.addStep('alloc', `alloc: ${typeName}@${addr}`, line, { hid, type: typeName, fields: fieldsArr, region: 'Eden', toVar: null, inFrame: this.currentFrame, addr });
      return addr;
  }

  generateBytecode(methodDecl, classDecl) {
      const bc = [];
      let off = 0;
      const add = (op, arg = '') => {
          bc.push({ off: '0x' + off.toString(16).toUpperCase().padStart(2, '0'), op, arg });
          off++;
      };
      
      const walk = (node) => {
          if (!node) return;
          switch (node.type) {
              case 'Block': node.stmts.forEach(walk); break;
              case 'VarDecl':
                  if (node.init) walk(node.init);
                  add(node.varType === 'int' ? 'istore' : 'astore', node.name);
                  break;
              case 'ExprStmt': walk(node.expr); add('pop'); break;
              case 'IfStmt':
                  walk(node.cond); add('ifeq', 'else');
                  walk(node.then);
                  if (node.els) { add('goto', 'end'); walk(node.els); }
                  break;
              case 'WhileStmt':
              case 'ForStmt': add('goto', 'loop'); break;
              case 'ReturnStmt':
                  if (node.value) { walk(node.value); add('areturn'); } else add('return');
                  break;
              case 'BinaryExpr':
                  walk(node.left); walk(node.right);
                  if (node.op === '+') add('iadd');
                  else if (node.op === '-') add('isub');
                  else if (node.op === '*') add('imul');
                  else if (node.op === '/') add('idiv');
                  else if (node.op === '==') add('if_icmpeq');
                  else add('invokedynamic', node.op);
                  break;
              case 'AssignExpr':
                  walk(node.value);
                  if (node.target.type === 'Identifier') add('astore', node.target.name);
                  else if (node.target.type === 'FieldAccess') add('putfield', node.target.field);
                  else if (node.target.type === 'ArrayAccess') add('iastore');
                  break;
              case 'MethodCall':
                  if (node.object && node.object.type === 'Identifier' && node.object.name === 'System') {
                      node.args.forEach(walk); add('invokevirtual', 'PrintStream.' + node.method);
                  } else {
                      node.args.forEach(walk); add('invokevirtual', node.method);
                  }
                  break;
              case 'FuncCall': node.args.forEach(walk); add('invokestatic', node.name); break;
              case 'Identifier': add('aload', node.name); break;
              case 'Literal': add('ldc', String(node.value)); break;
              case 'NewExpr': add('new', node.className); add('invokespecial', '<init>'); break;
              case 'NewArrayExpr': if (node.dims[0]) walk(node.dims[0]); add('newarray'); break;
              case 'ArrayAccess': walk(node.array); walk(node.index); add('iaload'); break;
              case 'FieldAccess': walk(node.object); add('getfield', node.field); break;
          }
      };

      if (methodDecl.body) walk(methodDecl.body);
      if (bc.length === 0 || (bc[bc.length - 1].op !== 'return' && bc[bc.length - 1].op !== 'areturn')) add('return');
      return bc;
  }

  run() {
    this.addStep('set_pc', 'JVM Bootstrap — loading classes', 1, { val: '0x0000', phase: 'ClassLoader: Bootstrap' });
    
    // Load classes
    for (const c of this.ast.classes) {
      this.classes.set(c.name, c);
      const methods = c.members.filter(m => m.type === 'MethodDecl');
      const statics = c.members.filter(m => m.type === 'FieldDecl' && m.mods.includes('static'));
      
      this.addStep('load_class', 'ClassLoader: loaded ' + c.name + (c.parent ? ' extends ' + c.parent : ''), c.line, {
        name: c.name, parent: c.parent, 
        methods: methods.map(m => ({ name: m.name, ret: m.retType, params: m.params.map(p=>p.type+' '+p.name).join(', ') })),
        statics: statics.map(s => ({ name: s.name, type: s.fieldType, val: 'null' }))
      });
    }

    // Static init
    let hasStatics = false;
    for (const c of this.ast.classes) {
      const statics = c.members.filter(m => m.type === 'FieldDecl' && m.mods.includes('static'));
      if (statics.length > 0) hasStatics = true;
    }
    
    if (hasStatics) {
      this.addStep('set_pc', 'Running <clinit> — static initializers', 2, { val: '0x0010', phase: '<clinit>' });
      for (const c of this.ast.classes) {
        const statics = c.members.filter(m => m.type === 'FieldDecl' && m.mods.includes('static'));
        for (const s of statics) {
          let val = '0';
          if (s.fieldType === 'String') val = 'null';
          else if (s.fieldType === 'boolean') val = 'false';
          
          if (s.init) {
            val = this.evalExpr(s.init);
          }
          this.globals.define(c.name + '.' + s.name, s.fieldType, val);
          this.addStep('set_static', `static ${s.fieldType} ${s.name} = ${val}`, s.line, {
            class: c.name, field: s.name, val: val
          });
        }
      }
    }

    // Find main
    let mainClass = null;
    let mainMethod = null;
    for (const c of this.ast.classes) {
      const m = c.members.find(m => m.type === 'MethodDecl' && m.name === 'main' && m.mods.includes('static'));
      if (m) { mainClass = c; mainMethod = m; break; }
    }

    if (mainMethod) {
      this.addStep('set_pc', 'main thread started', mainMethod.line, { val: '0x0020', phase: 'Thread: main' });
      this.callMethod(mainMethod, null, []);
      this.addStep('set_pc', 'main() returning', mainMethod.line, { val: '0xFFFF', phase: 'Thread: terminating' });
    }
    
    // build bcStubs for UI
    const bcStubs = [];
    for (const c of this.ast.classes) {
       for (const m of c.members.filter(x => x.type === 'MethodDecl')) {
           const bc = this.generateBytecode(m, c);
           bcStubs.push({ name: m.name, bc, open: true });
       }
    }

    // Convert internal classes format to what UI expects
    const uiClasses = this.ast.classes.map(c => ({
        name: c.name, parent: c.parent
    }));
    
    const uiMethods = [];
    for (const c of this.ast.classes) {
        for (const m of c.members.filter(x => x.type === 'MethodDecl')) {
            uiMethods.push({ name: m.name, ret: m.retType, params: m.params.map(p=>p.type+' '+p.name).join(', '), line: m.line });
        }
    }
    
    const uiStatics = [];
    for (const c of this.ast.classes) {
        for (const s of c.members.filter(x => x.type === 'FieldDecl' && x.mods.includes('static'))) {
             uiStatics.push({ type: s.fieldType, name: s.name, val: 'null' }); // simplified
        }
    }

    return { 
        steps: this.steps, 
        classes: uiClasses, 
        methods: uiMethods,
        statics: uiStatics,
        bcStubs: bcStubs
    };
  }

  callMethod(methodDecl, thisObj, argVals) {
    const prevScope = this.currentScope;
    const prevFrame = this.currentFrame;
    
    const scope = new Scope(this.globals, methodDecl.name);
    this.currentScope = scope;
    this.currentFrame = methodDecl.name;
    this.callStack.push(this.currentFrame);
    
    const locals = [];
    if (thisObj) {
      scope.define('this', thisObj.type, thisObj.addr, true, thisObj.hid);
      locals.push({ t: thisObj.type, n: 'this', v: thisObj.addr, ref: true });
    }
    
    for (let i = 0; i < methodDecl.params.length; i++) {
      const p = methodDecl.params[i];
      const val = i < argVals.length ? argVals[i] : null;
      scope.define(p.name, p.type, val, false, null); // simplification for ref types
      locals.push({ t: p.type, n: p.name, v: val, ref: false });
    }

    if (methodDecl.name === 'main') {
      locals.push({ t: 'String[]', n: 'args', v: '[]', ref: false });
    }
    
    this.addStep('push_frame', `push_frame: ${methodDecl.name}(...)`, methodDecl.line, {
      method: methodDecl.name, ret: methodDecl.retType, locals
    });

    if (methodDecl.body) {
      this.executeBlock(methodDecl.body);
    }
    
    const retVal = this.returnVal;
    
    this.isReturning = false;
    this.returnVal = null;
    
    let retStr = String(retVal);
    if (retVal === null || retVal === undefined) retStr = '';
    
    this.addStep('pop_frame', `pop_frame: ${methodDecl.name} returned ${retStr}`, methodDecl.line, { method: methodDecl.name });
    
    this.callStack.pop();
    this.currentScope = prevScope;
    this.currentFrame = prevFrame;
    
    return retVal;
  }

  executeBlock(block) {
    const prevScope = this.currentScope;
    this.currentScope = new Scope(prevScope, "block");
    
    for (const stmt of block.stmts) {
      this.executeStmt(stmt);
      if (this.isReturning || this.isBreaking || this.isContinuing || this.thrownEx) break;
    }
    
    this.currentScope = prevScope;
  }

  executeStmt(stmt) {
    if (!stmt) return;
    
    switch (stmt.type) {
      case 'Block':
        this.executeBlock(stmt);
        break;
      case 'VarDecl':
        let initVal = null;
        if (stmt.init) {
          initVal = this.evalExpr(stmt.init);
        } else {
           if (stmt.varType === 'int' || stmt.varType === 'double' || stmt.varType === 'long') initVal = 0;
           else if (stmt.varType === 'boolean') initVal = false;
           else initVal = 'null';
        }
        
        let hid = null, isRef = false;
        const isHeapInit = stmt.init && (
          stmt.init.type === 'NewExpr' ||
          stmt.init.type === 'NewArrayExpr' ||
          stmt.init.type === 'ArrayInit'
        );
        if (isHeapInit) {
          const found = this.getHeapObjByAddr(initVal);
          if (found) { hid = found.hid; isRef = true; }
        } else if (initVal === 'null') {
          isRef = false;
        }

        // Scanner special case
        if (stmt.init && stmt.init.type === 'NewExpr' && stmt.init.className === 'Scanner') {
            this.currentScope.define(stmt.name, 'Scanner', 'System.in', false, null);
            this.addStep('set_pc', `Scanner ${stmt.name} = new Scanner(System.in) — stdin ready`, stmt.line, { val: this.hexLine(stmt.line), phase: 'Scanner init' });
            this.addStep('set_local', `Scanner ${stmt.name} wraps System.in`, stmt.line, { inFrame: this.currentFrame, var: stmt.name, val: 'stdin', ref: false });
        } else {
            this.currentScope.define(stmt.name, stmt.varType, initVal, isRef, hid);
            this.addStep('set_pc', `declare ${stmt.varType} ${stmt.name} = ${initVal}`, stmt.line, { val: this.hexLine(stmt.line), phase: 'Executing' });
            this.addStep('set_local', `${stmt.varType} ${stmt.name} = ${initVal}`, stmt.line, { inFrame: this.currentFrame, var: stmt.name, val: initVal, ref: isRef });
        }
        break;
      case 'ExprStmt':
        this.addStep('set_pc', `exec: ${stmt.expr.type}`, stmt.line, { val: this.hexLine(stmt.line), phase: 'Executing' });
        this.evalExpr(stmt.expr);
        break;
      case 'IfStmt':
        const cond = this.evalExpr(stmt.cond);
        const isTruthy = cond !== 'false' && cond !== '0' && cond !== 'null' && cond !== '' && cond !== false && cond !== 0;
        this.addStep('set_pc', `if (...) ${isTruthy ? 'TRUE' : 'FALSE'}`, stmt.line, { val: this.hexLine(stmt.line), phase: isTruthy ? 'if TRUE' : 'if FALSE' });
        if (isTruthy) {
          this.executeStmt(stmt.then);
        } else if (stmt.els) {
          this.executeStmt(stmt.els);
        }
        break;
      case 'WhileStmt':
        let loopCount = 0;
        while (true) {
          if (loopCount++ > 10000) throw new Error("Infinite loop detected");
          const condW = this.evalExpr(stmt.cond);
          const truthyW = condW !== 'false' && condW !== '0' && condW !== 'null' && condW !== '' && condW !== false && condW !== 0;
          this.addStep('set_pc', `while (...) ${truthyW ? 'TRUE' : 'FALSE'}`, stmt.line, { val: this.hexLine(stmt.line), phase: truthyW ? 'while TRUE' : 'while FALSE' });
          if (!truthyW) break;
          this.executeStmt(stmt.body);
          if (this.isBreaking) { this.isBreaking = false; break; }
          if (this.isContinuing) { this.isContinuing = false; continue; }
          if (this.isReturning || this.thrownEx) break;
        }
        break;
      case 'ForStmt':
        const prevScopeFor = this.currentScope;
        this.currentScope = new Scope(prevScopeFor, "for");
        if (stmt.init) this.executeStmt(stmt.init);
        let forCount = 0;
        while (true) {
          if (forCount++ > 10000) throw new Error("Infinite loop detected");
          if (stmt.cond) {
            const condF = this.evalExpr(stmt.cond);
            const truthyF = condF !== 'false' && condF !== '0' && condF !== 'null' && condF !== '' && condF !== false && condF !== 0;
            this.addStep('set_pc', `for check ${truthyF ? 'TRUE' : 'FALSE'}`, stmt.line, { val: this.hexLine(stmt.line), phase: 'for loop' });
            if (!truthyF) break;
          }
          this.executeStmt(stmt.body);
          if (this.isBreaking) { this.isBreaking = false; break; }
          if (this.isContinuing) { this.isContinuing = false; }
          if (this.isReturning || this.thrownEx) break;
          if (stmt.update) this.evalExpr(stmt.update);
        }
        this.currentScope = prevScopeFor;
        break;
      case 'ReturnStmt':
        if (stmt.value) {
          this.returnVal = this.evalExpr(stmt.value);
        }
        this.isReturning = true;
        break;
      case 'BreakStmt':
        this.isBreaking = true;
        break;
      case 'ContinueStmt':
        this.isContinuing = true;
        break;
      case 'ThrowStmt':
        const ex = this.evalExpr(stmt.expr);
        this.thrownEx = ex; // simplification
        this.addStep('throw_ex', 'Thrown', stmt.line, { ex: 'Exception', msg: ex, caught: false });
        break;
      case 'TryCatchStmt':
        this.executeBlock(stmt.tryBlock);
        if (this.thrownEx) {
           // Basic catch
           if (stmt.catches.length > 0) {
             const catchBlock = stmt.catches[0];
             const prevEx = this.thrownEx;
             this.thrownEx = null;
             this.addStep('set_pc', 'Catch exception', catchBlock.line, { val: this.hexLine(catchBlock.line), phase: 'catch' });
             const catchScope = new Scope(this.currentScope, "catch");
             catchScope.define(catchBlock.exName, catchBlock.exType, prevEx);
             const prevScopeC = this.currentScope;
             this.currentScope = catchScope;
             this.executeBlock(catchBlock.block);
             this.currentScope = prevScopeC;
           }
        }
        if (stmt.fin) {
           this.addStep('set_pc', 'Finally block', stmt.fin.line, { val: this.hexLine(stmt.fin.line), phase: 'finally' });
           this.executeBlock(stmt.fin);
        }
        break;
    }
  }

  evalExpr(expr) {
    if (!expr) return null;
    
    switch (expr.type) {
      case 'Literal':
        return expr.value;
      case 'Identifier':
        const val = this.currentScope.get(expr.name);
        if (val) return val.val;
        
        // Check instance fields (implicit 'this')
        const thisValImpl = this.currentScope.get('this');
        if (thisValImpl && thisValImpl.hid) {
            const hObj = this.heap.get(thisValImpl.hid);
            if (hObj && hObj.fields && expr.name in hObj.fields) {
                return hObj.fields[expr.name];
            }
        }

        // Check static fields
        for (const [cname, cls] of this.classes) {
           const sf = cls.members.find(m => m.type === 'FieldDecl' && m.mods.includes('static') && m.name === expr.name);
           if (sf) {
             const v = this.globals.get(cname + '.' + sf.name);
             if (v) return v.val;
           }
        }
        return expr.name;
      case 'ThisExpr':
        const tval = this.currentScope.get('this');
        return tval ? tval.val : 'this';
      case 'AssignExpr':
        const rightVal = this.evalExpr(expr.value);
        let finalVal = rightVal;
        
        if (expr.target.type === 'Identifier') {
           const targetName = expr.target.name;
           const currentV = this.currentScope.get(targetName);
           
           if (expr.op !== '=') {
              const curNum = parseFloat(currentV ? currentV.val : 0) || 0;
              const rightNum = parseFloat(rightVal) || 0;
              if (expr.op === '+=') finalVal = curNum + rightNum;
              else if (expr.op === '-=') finalVal = curNum - rightNum;
              else if (expr.op === '*=') finalVal = curNum * rightNum;
              else if (expr.op === '/=') finalVal = curNum / rightNum;
              
              if (expr.op === '+=' && typeof currentV?.val === 'string') {
                 finalVal = String(currentV.val) + String(rightVal);
              }
           }
           
           if (finalVal === 'null') {
              this.currentScope.assign(targetName, 'null', false, null);
              this.addStep('null_ref', `${targetName} = null (reference cleared)`, expr.line, { inFrame: this.currentFrame, var: targetName });
           } else {
              this.currentScope.assign(targetName, finalVal, false, null); // simpl
              this.addStep('set_local', `${targetName} = ${finalVal}`, expr.line, { inFrame: this.currentFrame, var: targetName, val: finalVal, ref: false });
           }
           return finalVal;
        } else if (expr.target.type === 'FieldAccess') {
           // Simplification for this.x = y
           if (expr.target.object.type === 'ThisExpr') {
               const tval = this.currentScope.get('this');
               if (tval && tval.hid) {
                   const hObj = this.heap.get(tval.hid);
                   if (hObj) {
                       hObj.fields[expr.target.field] = finalVal;
                       this.addStep('set_field', `this.${expr.target.field} = ${finalVal}`, expr.line, { hid: tval.hid, field: expr.target.field, val: finalVal });
                   }
               }
           }
           return finalVal;
        } else if (expr.target.type === 'ArrayAccess') {
           const arrAddr = this.evalExpr(expr.target.array);
           const idx = this.evalExpr(expr.target.index);
           const hMatch = this.getHeapObjByAddr(arrAddr);
           
           if (expr.op !== '=') {
               const curNum = parseFloat(hMatch && hMatch.obj.fields[`[${idx}]`] !== undefined ? hMatch.obj.fields[`[${idx}]`] : 0) || 0;
               const rightNum = parseFloat(rightVal) || 0;
               if (expr.op === '+=') finalVal = curNum + rightNum;
               else if (expr.op === '-=') finalVal = curNum - rightNum;
               else if (expr.op === '*=') finalVal = curNum * rightNum;
               else if (expr.op === '/=') finalVal = curNum / rightNum;
           }

           if (hMatch && hMatch.obj.fields) {
               hMatch.obj.fields[`[${idx}]`] = finalVal;
               let targetName = expr.target.array.name || 'array';
               this.addStep('set_field', `${targetName}[${idx}] = ${finalVal}`, expr.line, { hid: hMatch.hid, field: `[${idx}]`, val: finalVal });
           }
           return finalVal;
        }
        return finalVal;
      case 'BinaryExpr':
        const l = this.evalExpr(expr.left);
        const r = this.evalExpr(expr.right);
        if (expr.op === '+') {
            if (typeof l === 'string' || typeof r === 'string') return String(l) + String(r);
            return (parseFloat(l) || 0) + (parseFloat(r) || 0);
        }
        if (expr.op === '-') return (parseFloat(l) || 0) - (parseFloat(r) || 0);
        if (expr.op === '*') return (parseFloat(l) || 0) * (parseFloat(r) || 0);
        if (expr.op === '/') {
            const numL = parseFloat(l) || 0;
            const numR = parseFloat(r) || 0;
            if (Number.isInteger(numL) && Number.isInteger(numR)) return Math.trunc(numL / numR);
            return numL / numR;
        }
        if (expr.op === '%') return (parseFloat(l) || 0) % (parseFloat(r) || 0);
        if (expr.op === '==') return l == r;
        if (expr.op === '!=') return l != r;
        if (['<', '>', '<=', '>='].includes(expr.op)) {
            const numL = parseFloat(l);
            const numR = parseFloat(r);
            if (isNaN(numL) || isNaN(numR)) return false;
            if (expr.op === '<') return numL < numR;
            if (expr.op === '>') return numL > numR;
            if (expr.op === '<=') return numL <= numR;
            if (expr.op === '>=') return numL >= numR;
        }
        if (expr.op === '&&') return l && r;
        if (expr.op === '||') return l || r;
        return 0;
      case 'UnaryExpr':
        if (expr.op === '!') return !this.evalExpr(expr.expr);
        if (expr.op === '-') return -(parseFloat(this.evalExpr(expr.expr)) || 0);
        
        if (expr.op === '++' || expr.op === '--') {
           if (expr.expr.type === 'Identifier') {
               const targetName = expr.expr.name;
               const currentV = this.currentScope.get(targetName);
               const curNum = parseFloat(currentV ? currentV.val : 0) || 0;
               const newVal = expr.op === '++' ? curNum + 1 : curNum - 1;
               this.currentScope.assign(targetName, newVal, false, null);
               this.addStep('set_local', `${targetName} = ${newVal}`, expr.line, { inFrame: this.currentFrame, var: targetName, val: newVal, ref: false });
               return expr.prefix ? newVal : curNum;
           }
        }
        return this.evalExpr(expr.expr);
      case 'FuncCall':
        const args = expr.args.map(a => this.evalExpr(a));
        // Find method
        for (const [cname, cls] of this.classes) {
           const md = cls.members.find(m => m.type === 'MethodDecl' && m.name === expr.name && m.mods.includes('static'));
           if (md) {
              this.addStep('set_pc', `invokestatic: ${expr.name}(...)`, expr.line, { val: this.hexLine(expr.line), phase: 'invokestatic ' + expr.name });
              return this.callMethod(md, null, args);
           }
        }
        // Check if it's a method in the current class (instance method)
        if (this.currentScope.get('this')) {
            const thisVal = this.currentScope.get('this');
            const hObj = this.heap.get(thisVal.hid);
            if (hObj) {
                const cls = this.classes.get(hObj.type);
                if (cls) {
                    const md = cls.members.find(m => m.type === 'MethodDecl' && m.name === expr.name);
                    if (md) {
                       this.addStep('set_pc', `invokevirtual: this.${expr.name}(...)`, expr.line, { val: this.hexLine(expr.line), phase: 'invokevirtual ' + expr.name });
                       return this.callMethod(md, { type: hObj.type, addr: thisVal.val, hid: thisVal.hid }, args);
                    }
                }
            }
        }
        return '???';
      case 'MethodCall':
        // Math library
        if (expr.object.type === 'Identifier' && expr.object.name === 'Math') {
            const args2 = expr.args.map(a => parseFloat(this.evalExpr(a)) || 0);
            this.addStep('set_pc', `invokestatic: Math.${expr.method}(...)`, expr.line, { val: this.hexLine(expr.line), phase: 'Math.' + expr.method });
            if (expr.method === 'max') return Math.max(args2[0], args2[1]);
            if (expr.method === 'min') return Math.min(args2[0], args2[1]);
            if (expr.method === 'abs') return Math.abs(args2[0]);
            if (expr.method === 'sqrt') return Math.sqrt(args2[0]);
            if (expr.method === 'pow') return Math.pow(args2[0], args2[1]);
        }

        // special System.out.print / println
        if (expr.object.type === 'FieldAccess' && expr.object.object.type === 'Identifier' && expr.object.object.name === 'System' && expr.object.field === 'out') {
           if (expr.method === 'println' || expr.method === 'print') {
              const msg = expr.args.length > 0 ? this.evalExpr(expr.args[0]) : '';
              this.addStep('set_pc', `invokevirtual: PrintStream.${expr.method}`, expr.line, { val: this.hexLine(expr.line), phase: `System.out.${expr.method}` });
              this.addStep('console_out', `${expr.method}: "${msg}"`, expr.line, { msg: msg, cls: expr.method === 'print' ? 'warn' : 'ok', isPrint: expr.method === 'print' });
              return null;
           }
        }
        // Scanner nextXxx
        if (expr.object.type === 'Identifier' && this.currentScope.get(expr.object.name)?.type === 'Scanner') {
            let sVal = "0";
            if (Array.isArray(this.scannerValues) && this.scannerValues.length > 0) {
                sVal = String(this.scannerValues.shift());
            } else if (!Array.isArray(this.scannerValues) && Object.keys(this.scannerValues).length > 0) {
                const k = Object.keys(this.scannerValues)[0];
                sVal = String(this.scannerValues[k]);
                delete this.scannerValues[k];
            }
            
            this.addStep('set_pc', `${expr.object.name}.${expr.method}() — reading from stdin`, expr.line, { val: this.hexLine(expr.line), phase: 'System.in read' });
            this.addStep('console_out', sVal, expr.line, { msg: sVal, cls: 'info' });
            
            if (expr.method === 'nextInt' || expr.method === 'nextDouble' || expr.method === 'nextLong') return parseFloat(sVal) || 0;
            if (expr.method === 'nextBoolean') return sVal === 'true';
            return sVal;
        }

        // Normal obj.method()
        if (expr.object.type === 'Identifier' || expr.object.type === 'Literal') {
             let strVal = null;
             let objVar = null;
             
             if (expr.object.type === 'Literal' && typeof expr.object.value === 'string') {
                 strVal = expr.object.value;
             } else if (expr.object.type === 'Identifier') {
                 objVar = this.currentScope.get(expr.object.name);
                 if (objVar && typeof objVar.val === 'string' && !objVar.val.startsWith('0x') && objVar.val !== 'null') {
                     strVal = objVar.val;
                 }
             }

             if (strVal !== null) {
                 const args2 = expr.args.map(a => this.evalExpr(a));
                 this.addStep('set_pc', `invokevirtual: String.${expr.method}(...)`, expr.line, { val: this.hexLine(expr.line), phase: 'invokevirtual ' + expr.method });
                 if (expr.method === 'length') return strVal.length;
                 if (expr.method === 'equals') return strVal === args2[0];
                 if (expr.method === 'charAt') return strVal.charAt(args2[0]);
                 if (expr.method === 'substring') return strVal.substring(args2[0], args2[1] !== undefined ? args2[1] : strVal.length);
                 if (expr.method === 'toUpperCase') return strVal.toUpperCase();
                 if (expr.method === 'toLowerCase') return strVal.toLowerCase();
                 if (expr.method === 'getMessage') return strVal;
                 if (expr.method === 'indexOf') return strVal.indexOf(args2[0]);
                 if (expr.method === 'contains') return strVal.includes(args2[0]);
                 if (expr.method === 'startsWith') return strVal.startsWith(args2[0]);
                 if (expr.method === 'endsWith') return strVal.endsWith(args2[0]);
                 if (expr.method === 'replace') return strVal.split(args2[0]).join(args2[1]);
                 if (expr.method === 'trim') return strVal.trim();
                 if (expr.method === 'toCharArray') {
                     const hid = this.mkHid();
                     const addr = this.mkAddr();
                     const size = strVal.length;
                     let fieldsObj = {};
                     let fieldsArr = [];
                     for (let i = 0; i < size; i++) {
                         fieldsObj[`[${i}]`] = strVal[i];
                         fieldsArr.push({ n: `[${i}]`, v: strVal[i], ref: false });
                     }
                     this.heap.set(hid, { type: 'char[]', addr, isArray: true, length: size, fields: fieldsObj });
                     this.addStep('alloc', `alloc: char[]@${addr}`, expr.line, { hid, type: 'char[]', fields: fieldsArr, region: 'Eden', toVar: null, inFrame: this.currentFrame, addr });
                     return addr;
                 }
             }

             if (objVar) {
                 // Resolve hid: prefer stored hid, fallback to address lookup
                 let resolvedHid = objVar.hid;
                 if (!resolvedHid && objVar.val && typeof objVar.val === 'string' && objVar.val.startsWith('0x')) {
                     const found = this.getHeapObjByAddr(objVar.val);
                     if (found) resolvedHid = found.hid;
                 }
                 if (resolvedHid) {
                     const hObj = this.heap.get(resolvedHid);
                     if (hObj) {
                         let cls = this.classes.get(hObj.type);
                         let md = null;
                         while (cls) {
                             md = cls.members.find(m => m.type === 'MethodDecl' && m.name === expr.method);
                             if (md) break;
                             cls = cls.parent ? this.classes.get(cls.parent) : null;
                         }
                         if (md) {
                             const args2 = expr.args.map(a => this.evalExpr(a));
                             this.addStep('set_pc', `invokevirtual: ${hObj.type}.${expr.method}(...)`, expr.line, { val: this.hexLine(expr.line), phase: 'invokevirtual ' + expr.method });
                             return this.callMethod(md, { type: hObj.type, addr: objVar.val, hid: resolvedHid }, args2);
                         }
                     }
                 }
             }
        }
        
        // Arrays.sort()
        if (expr.object.type === 'Identifier' && expr.object.name === 'Arrays' && expr.method === 'sort') {
            const arrAddr = this.evalExpr(expr.args[0]);
            const arrObjMatch = this.getHeapObjByAddr(arrAddr);
            if (arrObjMatch && arrObjMatch.obj.isArray) {
                const arrObj = arrObjMatch.obj;
                let items = [];
                for (let i = 0; i < arrObj.length; i++) items.push(arrObj.fields[`[${i}]`]);
                items.sort();
                for (let i = 0; i < arrObj.length; i++) arrObj.fields[`[${i}]`] = items[i];
                this.addStep('set_pc', `invokestatic: Arrays.sort(...)`, expr.line, { val: this.hexLine(expr.line), phase: 'Arrays.sort' });
            }
            return null;
        }

        return '???';
      case 'NewExpr':
        const clsName = expr.className;
        if (clsName === 'String' && expr.args.length === 1) {
            const argAddr = this.evalExpr(expr.args[0]);
            const arrObjMatch = this.getHeapObjByAddr(argAddr);
            if (arrObjMatch && arrObjMatch.obj.isArray) {
                const arrObj = arrObjMatch.obj;
                let str = "";
                for (let i = 0; i < arrObj.length; i++) str += arrObj.fields[`[${i}]`];
                this.addStep('set_pc', `invokespecial: new String(char[])`, expr.line, { val: this.hexLine(expr.line), phase: 'new String' });
                return str;
            }
        }
        
        const cls = this.classes.get(clsName);
        const hid = this.mkHid();
        const addr = this.mkAddr();
        
        let fields = [];
        let currClsForFields = cls;
        while (currClsForFields) {
           const instanceFields = currClsForFields.members.filter(m => m.type === 'FieldDecl' && !m.mods.includes('static'));
           for (const f of instanceFields) {
               if (!fields.find(x => x.n === f.name)) {
                   let iv = 'null';
                   if (f.fieldType === 'int' || f.fieldType === 'double' || f.fieldType === 'long' || f.fieldType === 'short' || f.fieldType === 'byte') iv = 0;
                   if (f.fieldType === 'boolean') iv = false;
                   fields.push({ n: f.name, v: iv, ref: false });
               }
           }
           currClsForFields = currClsForFields.parent ? this.classes.get(currClsForFields.parent) : null;
        }
        
        this.addStep('set_pc', `invokespecial: new ${clsName}(...)`, expr.line, { val: this.hexLine(expr.line), phase: 'new ' + clsName });
        
        this.heap.set(hid, { type: clsName, addr, fields: fields.reduce((acc, f) => { acc[f.n] = f.v; return acc; }, {}) });
        this.addStep('alloc', `alloc: ${clsName}@${addr}`, expr.line, { hid, type: clsName, fields, region: 'Eden', toVar: null, inFrame: this.currentFrame, addr });
        
        // Constructor call
        if (cls) {
           const ctor = cls.members.find(m => m.type === 'MethodDecl' && m.isCtor);
           if (ctor) {
               const ctorArgs = expr.args.map(a => this.evalExpr(a));
               this.callMethod(ctor, { type: clsName, addr, hid }, ctorArgs);
               
               // sync fields back
               const hObj = this.heap.get(hid);
               const outFields = [];
               for (const [k, v] of Object.entries(hObj.fields)) outFields.push({ n: k, v: v, ref: false });
               // Just to update the UI
               this.addStep('set_pc', `${clsName} constructor complete`, expr.line, { val: this.hexLine(expr.line), phase: 'ctor done' });
           }
        }
        return addr;
      case 'NewArrayExpr':
        const dims = expr.dims.map(d => d ? this.evalExpr(d) : null);
        return this.allocateArray(expr.elemType, dims, expr.line);
      case 'ArrayInit':
        return this.allocateArrayInit(expr.elems, expr.line);
      case 'ArrayAccess':
        const arrAddr = this.evalExpr(expr.array);
        const idx = this.evalExpr(expr.index);
        const hMatch = this.getHeapObjByAddr(arrAddr);
        if (hMatch && hMatch.obj.fields[`[${idx}]`] !== undefined) {
            return hMatch.obj.fields[`[${idx}]`];
        }
        return 'null';
      case 'FieldAccess':
        if (expr.field === 'length') {
            const fAddr = this.evalExpr(expr.object);
            const fMatch = this.getHeapObjByAddr(fAddr);
            if (fMatch && fMatch.obj.isArray) return fMatch.obj.length;
        }

        if (expr.object.type === 'ThisExpr') {
            const tv = this.currentScope.get('this');
            if (tv && tv.hid) {
                const ho = this.heap.get(tv.hid);
                if (ho && ho.fields[expr.field] !== undefined) return ho.fields[expr.field];
            }
        } else if (expr.object.type === 'Identifier') {
            const ov = this.currentScope.get(expr.object.name);
            if (ov) {
                let resolvedHid = ov.hid;
                if (!resolvedHid && ov.val && typeof ov.val === 'string' && ov.val.startsWith('0x')) {
                    const found = this.getHeapObjByAddr(ov.val);
                    if (found) resolvedHid = found.hid;
                }
                if (resolvedHid) {
                    const ho = this.heap.get(resolvedHid);
                    if (ho && ho.fields[expr.field] !== undefined) return ho.fields[expr.field];
                }
            }
            // Check static field
            const cval = this.globals.get(expr.object.name + '.' + expr.field);
            if (cval) return cval.val;
        }
        return '???';
      case 'TernaryExpr':
        const tcond = this.evalExpr(expr.cond);
        const ttruthy = tcond !== 'false' && tcond !== '0' && tcond !== 'null' && tcond !== '' && tcond !== false && tcond !== 0;
        if (ttruthy) return this.evalExpr(expr.then);
        return this.evalExpr(expr.els);
    }
    return null;
  }
}
