pub struct Finding<'a> {
    pub revision: &'a str,
    pub severity: u8,
    pub open: bool,
}

pub type Decision = (&'static str, &'static str);
