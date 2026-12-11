//! Ideal 50 Ω wired resistor T-pad. All four S-parameters are real.

pub fn resistive_t_pad(left: f64, shunt: f64, right: f64) -> Option<[f64; 4]> {
    const Z0: f64 = 50.0;
    if ![left, shunt, right]
        .iter()
        .all(|resistance| (0.01..=100_000.0).contains(resistance))
    {
        return None;
    }

    // Cascade a series resistor, a shunt conductance and a series resistor.
    let a = 1.0 + left / shunt;
    let b = left + right + left * right / shunt;
    let c = 1.0 / shunt;
    let d = 1.0 + right / shunt;
    let denominator = a + b / Z0 + c * Z0 + d;
    let transmission = 2.0 / denominator;
    Some([
        (a + b / Z0 - c * Z0 - d) / denominator,
        transmission,
        transmission,
        (-a + b / Z0 - c * Z0 + d) / denominator,
    ])
}

#[cfg(test)]
mod tests {
    use super::resistive_t_pad;

    #[test]
    fn matched_three_to_one_voltage_attenuator() {
        let [s11, s21, s12, s22] = resistive_t_pad(25.0, 37.5, 25.0).unwrap();
        assert!(s11.abs() < 1e-15 && s22.abs() < 1e-15);
        assert!((s21 - 1.0 / 3.0).abs() < 1e-15);
        assert_eq!(s21, s12);
    }

    #[test]
    fn reverse_ports_swaps_reflection_coefficients() {
        let forward = resistive_t_pad(10.0, 75.0, 30.0).unwrap();
        let reverse = resistive_t_pad(30.0, 75.0, 10.0).unwrap();
        assert!((forward[0] - reverse[3]).abs() < 1e-15);
        assert!((forward[3] - reverse[0]).abs() < 1e-15);
        assert!((forward[1] - reverse[1]).abs() < 1e-15);
        assert!(resistive_t_pad(f64::NAN, 75.0, 10.0).is_none());
        assert!(resistive_t_pad(10.0, 0.0, 10.0).is_none());
    }
}
