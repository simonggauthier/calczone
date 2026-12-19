import type { Expression } from './ast';
import { describe } from './format';
import { assignable, checkArity, mismatchText, paramAt, takesList, withArticle, type Type, type ValueType } from './types';
import type { UserFunction } from './user-function';

// Checks a user function's body against its declared types, without running it: the types of
// its parameters, literals and what the functions it calls return. Throws the error running it
// would, where the types alone tell. A value typed `any` passes, to be checked when it runs.
export class TypeChecker {
  private readonly params: ReadonlyMap<string, ValueType>;
  // The type of a name that isn't a parameter, as it is now; throws if there's none.
  private readonly lookUp: (name: string) => Type;

  constructor(params: ReadonlyMap<string, ValueType>, lookUp: (name: string) => Type) {
    this.params = params;
    this.lookUp = lookUp;
  }

  // Throws unless `fn`'s body gives what it declares it returns.
  checkFunction(fn: UserFunction): void {
    const returns = fn.signature.returns;
    const body = this.check(fn.body);
    if (!assignable(body, returns)) {
      throw new TypeError(`${fn.name}() must return ${withArticle(returns)}, not ${withArticle(body)}`);
    }
  }

  check(expression: Expression): Type {
    switch (expression.kind) {
      case 'number':
      case 'string':
        return expression.kind;
      case 'reference':
        return this.params.get(expression.name) ?? this.lookUp(expression.name);
      case 'unary':
        this.number(expression.operand);
        return 'number';
      case 'binary':
        if (expression.operator === '+') return this.add(expression.left, expression.right);
        this.number(expression.left);
        this.number(expression.right);
        return 'number';
      case 'call':
        return this.call(expression);
    }
  }

  // `+` on two numbers, two strings or two lists. With an `any`, it's the other operand's type.
  private add(left: Expression, right: Expression): Type {
    const a = this.defined(left);
    const b = this.defined(right);
    if (a === 'any') return typeof b === 'string' ? b : 'any';
    if (b === 'any') return typeof a === 'string' ? a : 'any';
    if (a === b && (a === 'number' || a === 'string' || a === 'list')) return a;
    const [kindA, kindB] = [mismatchText(a, 'any'), mismatchText(b, 'any')];
    throw new TypeError(`+ needs two numbers, two strings or two lists, got a ${kindA} and a ${kindB}`);
  }

  private call(expression: Extract<Expression, { kind: 'call' }>): Type {
    const { name, args } = expression;
    const callee = this.params.get(name) ?? this.lookUp(name);
    if (callee === 'any') {
      for (const arg of args) this.defined(arg);
      return 'any';
    }
    if (typeof callee === 'string') throw new TypeError(`${name} is not a function`);
    checkArity(callee, name, args.length);
    const types = args.map((arg) => this.defined(arg));
    // sum and avg take one list instead of numbers.
    if (types.length === 1 && types[0] === 'list' && takesList(callee)) return callee.returns;
    types.forEach((type, i) => expectType(type, paramAt(callee, i)!, describe(args[i])));
    return callee.returns;
  }

  // An operand's type, which must not be `void`.
  private defined(expression: Expression): ValueType {
    const type = this.check(expression);
    if (type === 'void') throw new TypeError(`${describe(expression)} has no value`);
    return type;
  }

  private number(expression: Expression): void {
    expectType(this.defined(expression), 'number', describe(expression));
  }
}

function expectType(type: ValueType, expected: ValueType, description: string): void {
  if (assignable(type, expected)) return;
  throw new TypeError(`${description} is a ${mismatchText(type, expected)}, not ${withArticle(expected)}`);
}
