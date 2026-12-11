//! Enters a systemd user scope without changing the worker's PID.
//!
//! The systemd library and user manager are optional. A confirmed rejection
//! leaves the command in its original cgroup; an unconfirmed scope cannot exec.

use std::env;
use std::process::{Command, ExitCode};

#[cfg(unix)]
use std::os::unix::process::CommandExt;

fn product(value: &str, multiplier: u32) -> String {
    let mut carry = 0;
    let mut digits = Vec::new();
    for digit in value.bytes().rev() {
        let n = u32::from(digit - b'0') * multiplier + carry;
        digits.push((n % 10) as u8 + b'0');
        carry = n / 10;
    }
    while carry > 0 {
        digits.push((carry % 10) as u8 + b'0');
        carry /= 10;
    }
    while digits.len() > 1 && digits.last() == Some(&b'0') {
        digits.pop();
    }
    digits.reverse();
    String::from_utf8(digits).unwrap()
}

fn compare(a: &str, b: &str) -> std::cmp::Ordering {
    a.len().cmp(&b.len()).then_with(|| a.cmp(b))
}

// Work with decimal strings so even weights larger than a machine integer are valid.
fn weights(args: &[String]) -> Option<Vec<(String, u64)>> {
    let entries: Vec<_> = args
        .iter()
        .map(|item| {
            let (id, value) = item.split_once('=')?;
            if id.is_empty()
                || !id.bytes().all(|c| c.is_ascii_hexdigit())
                || value.is_empty()
                || !value.bytes().all(|c| c.is_ascii_digit())
            {
                return None;
            }
            let value = value.trim_start_matches('0');
            if value.is_empty() {
                return None;
            }
            Some((id.to_ascii_lowercase(), value.to_owned()))
        })
        .collect::<Option<_>>()?;
    let largest = entries
        .iter()
        .map(|(_, value)| value.as_str())
        .max_by(|a, b| compare(a, b))?;
    Some(
        entries
            .iter()
            .map(|(id, value)| {
                let scaled = product(value, 10_000);
                let mut low = 1;
                let mut high = 10_000;
                while low < high {
                    let middle = (low + high + 1) / 2;
                    if compare(&scaled, &product(largest, middle)) != std::cmp::Ordering::Less {
                        low = middle;
                    } else {
                        high = middle - 1;
                    }
                }
                (format!("aiur-project-{id}.slice"), u64::from(low))
            })
            .collect(),
    )
}

#[derive(PartialEq)]
enum ScopeResult {
    Entered,
    Unavailable,
    Unconfirmed,
}

#[cfg(target_os = "linux")]
mod systemd {
    use super::ScopeResult;
    use std::ffi::{c_char, c_int, c_void, CString};
    use std::ptr;
    use std::time::{Duration, SystemTime, UNIX_EPOCH};

    #[link(name = "dl")]
    extern "C" {
        fn dlopen(name: *const c_char, flags: c_int) -> *mut c_void;
        fn dlsym(handle: *mut c_void, name: *const c_char) -> *mut c_void;
        fn getuid() -> u32;
    }

    type Open = unsafe extern "C" fn(*mut *mut c_void) -> c_int;
    type New = unsafe extern "C" fn(
        *mut c_void,
        *mut *mut c_void,
        *const c_char,
        *const c_char,
        *const c_char,
        *const c_char,
    ) -> c_int;
    type Basic = unsafe extern "C" fn(*mut c_void, c_char, *const c_void) -> c_int;
    type Enter = unsafe extern "C" fn(*mut c_void, c_char, *const c_char) -> c_int;
    type Leave = unsafe extern "C" fn(*mut c_void) -> c_int;
    type Call =
        unsafe extern "C" fn(*mut c_void, *mut c_void, u64, *mut c_void, *mut *mut c_void) -> c_int;
    type Unref = unsafe extern "C" fn(*mut c_void) -> *mut c_void;

    struct Bus {
        bus: *mut c_void,
        new: New,
        basic: Basic,
        enter: Enter,
        leave: Leave,
        call: Call,
        bus_unref: Unref,
        message_unref: Unref,
    }

    impl Bus {
        unsafe fn open() -> Option<Self> {
            let library = dlopen(b"libsystemd.so.0\0".as_ptr().cast(), 2);
            if library.is_null() {
                return None;
            }
            macro_rules! load {
                ($name:literal, $kind:ty) => {{
                    let symbol = dlsym(library, concat!($name, "\0").as_ptr().cast());
                    if symbol.is_null() {
                        return None;
                    }
                    std::mem::transmute::<*mut c_void, $kind>(symbol)
                }};
            }
            let open: Open = load!("sd_bus_open_user", Open);
            let mut bus = ptr::null_mut();
            let runtime = format!("/run/user/{}", getuid());
            let inferred = std::env::var_os("XDG_RUNTIME_DIR").is_none()
                && std::path::Path::new(&runtime).join("bus").exists();
            if inferred {
                std::env::set_var("XDG_RUNTIME_DIR", &runtime);
            }
            let result = open(&mut bus);
            if inferred {
                std::env::remove_var("XDG_RUNTIME_DIR");
            }
            if result < 0 {
                return None;
            }
            Some(Self {
                bus,
                new: load!("sd_bus_message_new_method_call", New),
                basic: load!("sd_bus_message_append_basic", Basic),
                enter: load!("sd_bus_message_open_container", Enter),
                leave: load!("sd_bus_message_close_container", Leave),
                call: load!("sd_bus_call", Call),
                bus_unref: load!("sd_bus_unref", Unref),
                message_unref: load!("sd_bus_message_unref", Unref),
            })
        }

        unsafe fn message(&self, method: &str) -> Option<*mut c_void> {
            let method = CString::new(method).ok()?;
            let mut message = ptr::null_mut();
            let result = (self.new)(
                self.bus,
                &mut message,
                b"org.freedesktop.systemd1\0".as_ptr().cast(),
                b"/org/freedesktop/systemd1\0".as_ptr().cast(),
                b"org.freedesktop.systemd1.Manager\0".as_ptr().cast(),
                method.as_ptr(),
            );
            if result < 0 {
                None
            } else {
                Some(message)
            }
        }

        unsafe fn text(&self, m: *mut c_void, text: &str) -> bool {
            CString::new(text)
                .ok()
                .is_some_and(|s| (self.basic)(m, b's' as c_char, s.as_ptr().cast()) >= 0)
        }

        unsafe fn enter(&self, m: *mut c_void, kind: u8, signature: &str) -> bool {
            CString::new(signature)
                .ok()
                .is_some_and(|s| (self.enter)(m, kind as c_char, s.as_ptr()) >= 0)
        }

        unsafe fn leave(&self, m: *mut c_void) -> bool {
            (self.leave)(m) >= 0
        }

        unsafe fn send_status(&self, m: *mut c_void) -> c_int {
            let mut reply = ptr::null_mut();
            let result = (self.call)(self.bus, m, 1_000_000, ptr::null_mut(), &mut reply);
            if !reply.is_null() {
                (self.message_unref)(reply);
            }
            (self.message_unref)(m);
            result
        }

        unsafe fn send(&self, m: *mut c_void) -> bool {
            self.send_status(m) >= 0
        }

        unsafe fn scope(&self, slice: &str) -> Result<String, ScopeResult> {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_err(|_| ScopeResult::Unavailable)?
                .as_nanos();
            let unit = format!("aiur-worker-{}-{nanos}.scope", std::process::id());
            let m = self
                .message("StartTransientUnit")
                .ok_or(ScopeResult::Unavailable)?;
            let pid: u32 = 0; // systemd resolves zero to this bus connection's own process.
            let valid = self.text(m, &unit)
                && self.text(m, "fail")
                && self.enter(m, b'a', "(sv)")
                && self.enter(m, b'r', "sv")
                && self.text(m, "Slice")
                && self.enter(m, b'v', "s")
                && self.text(m, slice)
                && self.leave(m)
                && self.leave(m)
                && self.enter(m, b'r', "sv")
                && self.text(m, "PIDs")
                && self.enter(m, b'v', "au")
                && self.enter(m, b'a', "u")
                && (self.basic)(m, b'u' as c_char, (&pid as *const u32).cast()) >= 0
                && self.leave(m)
                && self.leave(m)
                && self.leave(m)
                && self.leave(m)
                && self.enter(m, b'a', "(sa(sv))")
                && self.leave(m);
            if !valid {
                (self.message_unref)(m);
                return Err(ScopeResult::Unavailable);
            }
            match self.send_status(m) {
                result if result >= 0 => Ok(unit),
                -1 | -2 | -3 | -13 | -22 | -95 => Err(ScopeResult::Unavailable),
                _ => Err(ScopeResult::Unconfirmed),
            }
        }

        unsafe fn set_weight(&self, slice: &str, weight: u64) -> bool {
            let Some(m) = self.message("SetUnitProperties") else {
                return false;
            };
            let runtime: i32 = 1;
            let valid = self.text(m, slice)
                && (self.basic)(m, b'b' as c_char, (&runtime as *const i32).cast()) >= 0
                && self.enter(m, b'a', "(sv)")
                && self.weight_property(m, weight)
                && self.leave(m);
            if !valid {
                (self.message_unref)(m);
                return false;
            }
            self.send(m)
        }

        unsafe fn weight_property(&self, m: *mut c_void, weight: u64) -> bool {
            self.enter(m, b'r', "sv")
                && self.text(m, "CPUWeight")
                && self.enter(m, b'v', "t")
                && (self.basic)(m, b't' as c_char, (&weight as *const u64).cast()) >= 0
                && self.leave(m)
                && self.leave(m)
        }

        unsafe fn start_slice(&self, slice: &str, weight: u64) -> bool {
            let Some(m) = self.message("StartTransientUnit") else {
                return false;
            };
            let valid = self.text(m, slice)
                && self.text(m, "fail")
                && self.enter(m, b'a', "(sv)")
                && self.weight_property(m, weight)
                && self.leave(m)
                && self.enter(m, b'a', "(sa(sv))")
                && self.leave(m);
            if !valid {
                (self.message_unref)(m);
                return false;
            }
            self.send(m)
        }
    }

    impl Drop for Bus {
        fn drop(&mut self) {
            unsafe {
                (self.bus_unref)(self.bus);
            }
        }
    }

    pub fn enter(slice: &str) -> ScopeResult {
        let Some(bus) = (unsafe { Bus::open() }) else {
            return ScopeResult::Unavailable;
        };
        match unsafe { bus.scope(slice) } {
            Ok(unit) => {
                // StartTransientUnit returns a job before the process has moved.
                for _ in 0..100 {
                    if std::fs::read_to_string("/proc/self/cgroup").is_ok_and(|s| s.contains(&unit))
                    {
                        return ScopeResult::Entered;
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
                ScopeResult::Unconfirmed
            }
            Err(reason) => reason,
        }
    }

    pub fn update(shares: &[(String, u64)]) -> bool {
        let Some(bus) = (unsafe { Bus::open() }) else {
            return false;
        };
        shares.iter().fold(true, |ok, (slice, weight)| unsafe {
            (bus.set_weight(slice, *weight)
                || bus.start_slice(slice, *weight)
                || bus.set_weight(slice, *weight))
                && ok
        })
    }
}

#[cfg(not(target_os = "linux"))]
mod systemd {
    use super::ScopeResult;

    pub fn enter(_slice: &str) -> ScopeResult {
        ScopeResult::Unavailable
    }
    pub fn update(_shares: &[(String, u64)]) -> bool {
        false
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("update") => {
            if weights(&args[1..]).is_some_and(|shares| systemd::update(&shares)) {
                ExitCode::SUCCESS
            } else {
                ExitCode::FAILURE
            }
        }
        Some("run") => {
            let Some(sep) = args.iter().position(|arg| arg == "--") else {
                return ExitCode::FAILURE;
            };
            if sep != 2 {
                return ExitCode::FAILURE;
            }
            let Some((id, command)) = args.get(1).zip(args.get(sep + 1)) else {
                return ExitCode::FAILURE;
            };
            if !id.is_empty() && id.bytes().all(|c| c.is_ascii_hexdigit()) {
                let own = format!("aiur-project-{}.slice", id.to_ascii_lowercase());
                // Never exec a worker before an accepted scope job has moved this PID.
                if systemd::enter(&own) == ScopeResult::Unconfirmed {
                    eprintln!("project CPU scope could not be confirmed; worker launch aborted");
                    return ExitCode::FAILURE;
                }
            }
            #[cfg(unix)]
            {
                let error = Command::new(command).args(&args[sep + 2..]).exec();
                eprintln!("agent exec failed: {error}");
            }
            #[cfg(not(unix))]
            {
                let _ = Command::new(command).args(&args[sep + 2..]).status();
            }
            ExitCode::FAILURE
        }
        _ => ExitCode::FAILURE,
    }
}

#[cfg(test)]
mod tests {
    use super::weights;

    #[test]
    fn normalizes_relative_weights_without_integer_overflow() {
        let input = ["aa=7".into(), "bb=3".into(), "cc=1".into()];
        assert_eq!(
            weights(&input).unwrap(),
            vec![
                ("aiur-project-aa.slice".into(), 10000),
                ("aiur-project-bb.slice".into(), 4285),
                ("aiur-project-cc.slice".into(), 1428)
            ]
        );
        let huge = [
            "aa=10000000000000000000000000000000000000000000000000".into(),
            "bb=1".into(),
        ];
        assert_eq!(weights(&huge).unwrap()[1].1, 1);
    }

    #[test]
    fn rejects_invalid_weights_and_slice_names() {
        for value in ["aa=0", "aa=-1", "../x=5", "aa=1.5", "=7"] {
            assert_eq!(weights(&[value.into()]), None);
        }
    }
}
