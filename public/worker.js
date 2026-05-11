importScripts('lexer.js', 'parser.js', 'interpreter.js');

self.onmessage = function(e) {
    const { code, scannerValues } = e.data;
    try {
        const lexer = new Lexer(code);
        const tokens = lexer.tokenize();
        const parser = new Parser(tokens);
        const ast = parser.parse();
        const interpreter = new Interpreter(ast, scannerValues, code);
        const sim = interpreter.run();
        self.postMessage({ success: true, sim });
    } catch (err) {
        self.postMessage({ success: false, error: err.message, stack: err.stack });
    }
};
