// Synthetic two-stack game fixture. Precondition belongs to the caller.
method Transfer(src: nat, dst: nat, count: nat, capacity: nat)
    returns (ok: bool, left: nat, right: nat)
  requires dst <= capacity
  ensures ok <==> 0 < count <= src && dst + count <= capacity
  ensures left + right == src + dst
  ensures right <= capacity
  ensures ok ==> left + count == src && right == dst + count
  ensures !ok ==> left == src && right == dst
{
  if count == 0 || count > src || count > capacity - dst {
    return false, src, dst;
  }
  return true, src - count, dst + count;
}
